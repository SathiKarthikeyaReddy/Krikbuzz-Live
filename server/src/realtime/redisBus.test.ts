import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listBallsAfter, type Ball } from '../balls.js';
import { MatchEngine } from '../engine.js';
import { seed } from '../migrate.js';
import { createTestDb, seededRng } from '../testing/context.js';
import { MiniRedis } from '../testing/miniRedis.js';
import { connect } from '../testing/ws.js';
import { Redis } from 'ioredis';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Hub } from './hub.js';
import { RedisBus } from './redisBus.js';
import type { LiveEvent } from './events.js';

let redis: MiniRedis;
let url: string;
beforeAll(async () => {
  redis = new MiniRedis();
  url = await redis.listen();
});
afterAll(() => redis.close());

describe('RedisBus', () => {
  it('delivers balls and events published on one instance to every instance, once', async () => {
    const [a, b] = await Promise.all([RedisBus.connect(url), RedisBus.connect(url)]);
    const balls: Ball[][] = [[], []];
    const events: LiveEvent[][] = [[], []];
    for (const [i, bus] of [a, b].entries()) {
      bus.subscribe((ball) => balls[i]!.push(ball));
      bus.subscribeEvents((event) => events[i]!.push(event));
    }
    const event: LiveEvent = { type: 'commentary', matchId: 'demo', seq: 1, text: 'Four' };
    await a.publishEvent(event);
    await b.publishEvent({ ...event, seq: 2 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events.map((list) => list.map((e) => (e as { seq: number }).seq))).toEqual([
      [1, 2],
      [1, 2],
    ]);
    expect(balls).toEqual([[], []]);
    await Promise.all([a.close(), b.close()]);
  });

  it('stops delivering to a listener that unsubscribed', async () => {
    const bus = await RedisBus.connect(url);
    const seen: LiveEvent[] = [];
    const unsubscribe = bus.subscribeEvents((event) => seen.push(event));
    unsubscribe();
    await bus.publishEvent({ type: 'commentary', matchId: 'demo', seq: 1, text: 'x' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(seen).toEqual([]);
    await bus.close();
  });
});

describe('RedisBus malformed input', () => {
  it('ignores a payload that is not JSON and keeps delivering', async () => {
    const bus = await RedisBus.connect(url);
    const seen: LiveEvent[] = [];
    bus.subscribeEvents((event) => seen.push(event));
    const raw = new Redis(url);
    await raw.publish('krikbuzz:events', 'not json');
    await bus.publishEvent({ type: 'commentary', matchId: 'demo', seq: 1, text: 'x' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(seen.map((e) => (e as { seq: number }).seq)).toEqual([1]);
    raw.disconnect();
    await bus.close();
  });
});

describe('two instances sharing a database and a Redis', () => {
  it('delivers a ball stored by instance A to fans connected to instance B, in order', async () => {
    const db = await createTestDb();
    await seed(db, {});
    const [busA, busB] = await Promise.all([RedisBus.connect(url), RedisBus.connect(url)]);
    const engineA = new MatchEngine(db, busA, seededRng(3));
    const hubB = new Hub(db, busB);
    const serverB: Server = createServer();
    hubB.attach(serverB);
    await new Promise<void>((resolve) => serverB.listen(0, '127.0.0.1', resolve));
    const { port } = serverB.address() as AddressInfo;

    const fan = await connect(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`, ['ball']);
    await engineA.deliver('demo', 5);
    await fan.waitFor(5);

    const stored = await listBallsAfter(db, 'demo', 0);
    expect(fan.messages.map((m) => m.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(fan.messages.map((m) => m.batter)).toEqual(stored.map((ball) => ball.batter));

    fan.ws.close();
    await hubB.close();
    await new Promise<void>((resolve) => serverB.close(() => resolve()));
    await Promise.all([busA.close(), busB.close()]);
    await db.close();
  });
});
