import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, type TestContext } from '../testing/context.js';
import { connect } from '../testing/ws.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext(21);
});
afterAll(() => ctx.close());

const connectToBalls = (url: string) => connect(url, ['ball']);
const seqs = (messages: Array<Record<string, unknown>>) => messages.map((m) => m.seq);
const url = (matchId: string, since?: number) =>
  `${ctx.wsUrl}/ws?matchId=${matchId}${since === undefined ? '' : `&since=${since}`}`;

describe('WebSocket hub', () => {
  it('sends every new ball as a ball message with an increasing seq', async () => {
    const client = await connectToBalls(url('demo'));
    await ctx.engine.deliver('demo', 5);
    await client.waitFor(5);
    expect(client.messages.every((m) => m.type === 'ball')).toBe(true);
    expect(seqs(client.messages)).toEqual([1, 2, 3, 4, 5]);
    expect(client.messages[4]).toMatchObject({ matchId: 'demo', scoreboard: { innings: 1 } });
    client.ws.close();
  });

  it('replays missed balls in order before live ones when reconnecting with since', async () => {
    const client = await connectToBalls(url('demo', 3));
    await client.waitFor(2);
    await ctx.engine.deliver('demo', 3);
    await client.waitFor(5);
    expect(seqs(client.messages)).toEqual([4, 5, 6, 7, 8]);
    client.ws.close();
  });

  it('replays everything when since is omitted', async () => {
    const client = await connectToBalls(url('demo'));
    await client.waitFor(8);
    expect(seqs(client.messages)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    client.ws.close();
  });

  it('has no gap or duplicate when balls are produced while replaying', async () => {
    const client = await connectToBalls(url('demo', 0));
    const producing = ctx.engine.deliver('demo', 20);
    await producing;
    await client.waitFor(28);
    expect(seqs(client.messages)).toEqual(Array.from({ length: 28 }, (_, i) => i + 1));
    client.ws.close();
  });

  it('fans one ball out to many clients, all in the same order', async () => {
    const clients = await Promise.all(
      Array.from({ length: 50 }, () => connectToBalls(url('demo', 28))),
    );
    const started = Date.now();
    await ctx.engine.deliver('demo', 3);
    await Promise.all(clients.map((c) => c.waitFor(3)));
    expect(Date.now() - started).toBeLessThan(1000);
    for (const c of clients) {
      expect(seqs(c.messages)).toEqual([29, 30, 31]);
      c.ws.close();
    }
  });

  it('closes the socket for an unknown match or an invalid since', async () => {
    expect(await (await connect(url('nope'))).closed).toBe(1008);
    expect(await (await connect(`${ctx.wsUrl}/ws?matchId=demo&since=-4`)).closed).toBe(1008);
    expect(await (await connect(`${ctx.wsUrl}/ws`)).closed).toBe(1008);
  });

  it('sends nothing to fans of other matches', async () => {
    await ctx.db.query(
      "INSERT INTO matches (id, title, team_a, team_b, overs_per_innings) VALUES ('other','O','A','B',2)",
    );
    const client = await connectToBalls(url('other'));
    await ctx.engine.deliver('demo', 1);
    await ctx.engine.deliver('other', 1);
    await client.waitFor(1);
    expect(client.messages).toHaveLength(1);
    expect(client.messages[0]).toMatchObject({ matchId: 'other', seq: 1 });
    client.ws.close();
  });
});
