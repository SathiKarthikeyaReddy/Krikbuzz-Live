import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db.js';
import { LocalBus } from '../realtime/bus.js';
import { createTestDb, seededRng } from '../testing/context.js';
import { MatchEngine } from '../engine.js';
import { seed } from '../migrate.js';
import { generateVAPIDKeys } from 'web-push';
import { PushService, webPushSender, type PushTarget } from './pushService.js';

let db: Db;
let bus: LocalBus;
let engine: MatchEngine;
beforeEach(async () => {
  db = await createTestDb();
  await seed(db, {});
  await db.query(
    "INSERT INTO matches (id, title, team_a, team_b, overs_per_innings) VALUES ('other', 'Other', 'A', 'B', 5)",
  );
  bus = new LocalBus();
  engine = new MatchEngine(db, bus, seededRng(5));
});
afterEach(() => db.close());

async function subscribe(endpoint: string, matchId = 'demo') {
  await db.query(
    'INSERT INTO push_subscriptions (endpoint, p256dh, auth, match_id) VALUES ($1, $2, $3, $4)',
    [endpoint, 'p', 'a', matchId],
  );
}
const remaining = async () =>
  (
    await db.query<{ endpoint: string }>(
      'SELECT endpoint FROM push_subscriptions ORDER BY endpoint',
    )
  ).rows.map((r) => r.endpoint);

/** Delivers balls one at a time until `count` wickets have fallen. */
async function playUntilWickets(count: number): Promise<void> {
  let wickets = 0;
  while (wickets < count) {
    const [ball] = await engine.deliver('demo', 1);
    if (ball!.wicket) wickets++;
  }
}

describe('PushService', () => {
  it('sends one alert per subscription of the match on a wicket, and nothing for other balls', async () => {
    await subscribe('https://push.test/a');
    await subscribe('https://push.test/b');
    const sent: Array<{ target: PushTarget; payload: Record<string, string> }> = [];
    const service = new PushService(db, bus, async (target, payload) => {
      sent.push({ target, payload: JSON.parse(payload) as Record<string, string> });
    });
    await playUntilWickets(1);
    await service.idle();
    expect(sent.map((s) => s.target.endpoint).sort()).toEqual([
      'https://push.test/a',
      'https://push.test/b',
    ]);
    expect(sent[0]!.target.keys).toEqual({ p256dh: 'p', auth: 'a' });
    expect(sent[0]!.payload.matchId).toBe('demo');
    expect(sent[0]!.payload.title).toContain('Wicket!');
    expect(sent[0]!.payload.body).toContain('WICKET!');
    await service.stop();
  });

  it('does not send to subscribers of another match', async () => {
    await subscribe('https://push.test/other', 'other');
    const send = vi.fn(async () => {});
    const service = new PushService(db, bus, send);
    await playUntilWickets(1);
    await service.idle();
    expect(send).not.toHaveBeenCalled();
    await service.stop();
  });

  it('removes a subscription the push service reports as gone', async () => {
    await subscribe('https://push.test/gone');
    await subscribe('https://push.test/ok');
    const service = new PushService(db, bus, async (target) => {
      if (target.endpoint.endsWith('gone'))
        throw Object.assign(new Error('gone'), { statusCode: 410 });
    });
    await playUntilWickets(1);
    await service.idle();
    expect(await remaining()).toEqual(['https://push.test/ok']);
    await service.stop();
  });

  it('keeps the subscription and does not throw when sending fails otherwise', async () => {
    await subscribe('https://push.test/a');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const service = new PushService(db, bus, async () => {
      throw Object.assign(new Error('secret-endpoint-details'), { statusCode: 500 });
    });
    await playUntilWickets(1);
    await expect(service.idle()).resolves.toBeUndefined();
    expect(await remaining()).toEqual(['https://push.test/a']);
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret-endpoint-details');
    log.mockRestore();
    await service.stop();
  });

  it('stops sending after stop', async () => {
    await subscribe('https://push.test/a');
    const send = vi.fn(async () => {});
    const service = new PushService(db, bus, send);
    await service.stop();
    await playUntilWickets(1);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('webPushSender', () => {
  it('calls the real web-push library, which rejects a malformed subscription before any network use', async () => {
    const keys = generateVAPIDKeys();
    const send = webPushSender({
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
      subject: 'mailto:test@example.com',
    });
    await expect(
      send({ endpoint: 'https://push.example.com/x', keys: { p256dh: 'bad', auth: 'bad' } }, '{}'),
    ).rejects.toThrow();
  });
});
