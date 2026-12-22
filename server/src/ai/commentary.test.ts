import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { listBallsAfter, type Ball } from '../balls.js';
import { createTestContext, type TestContext } from '../testing/context.js';
import { outage } from '../testing/stubLlm.js';
import { connect } from '../testing/ws.js';
import { ballFacts, templateCommentary } from './commentary.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext(11);
});
afterAll(() => ctx.close());
beforeEach(() => {
  ctx.llm.requests.length = 0;
  ctx.llm.handler = outage;
});

const storedBalls = (since: number) => listBallsAfter(ctx.db, 'demo', since);

describe('commentary', () => {
  it('stores the model line for every ball and pushes it keyed by seq', async () => {
    ctx.llm.handler = (r) => {
      const facts = JSON.parse(r.prompt) as ReturnType<typeof ballFacts>;
      return `${facts.batter} against ${facts.bowler}, what a contest.\n`;
    };
    const client = await connect(`${ctx.wsUrl}/ws?matchId=demo&since=999`, ['commentary']);
    const balls = await ctx.engine.deliver('demo', 4);
    await ctx.settle();

    const stored = await storedBalls(0);
    expect(stored.map((b) => b.commentary)).toEqual(
      balls.map((b) => `${b.batter} against ${b.bowler}, what a contest.`),
    );
    await client.waitFor(4);
    expect(client.messages).toEqual(
      balls.map((b, i) => ({
        type: 'commentary',
        matchId: 'demo',
        seq: b.seq,
        text: stored[i]!.commentary,
      })),
    );
    client.ws.close();
  });

  it('sends only the delivery data to the model', async () => {
    ctx.llm.handler = () => 'Nice.';
    const [ball] = await ctx.engine.deliver('demo', 1);
    await ctx.settle();
    expect(JSON.parse(ctx.llm.requests[0]!.prompt)).toEqual(ballFacts(ball!));
  });

  it('uses the template when the model is down', async () => {
    const [ball] = await ctx.engine.deliver('demo', 1);
    await ctx.settle();
    const [stored] = await storedBalls(ball!.seq - 1);
    expect(stored!.commentary).toBe(templateCommentary(ball!));
  });

  it.each([
    ['a number that is not in the data', 'He has now scored 999 runs in the series.'],
    ['spelled-out numbers', 'Twenty sixes in a row, remarkable.'],
    ['an empty reply', '   '],
    ['several lines', 'First line.\nSecond line.'],
    ['an over-long line', 'x'.repeat(201)],
  ])('uses the template when the model line has %s', async (_label, line) => {
    ctx.llm.handler = () => line;
    const [ball] = await ctx.engine.deliver('demo', 1);
    await ctx.settle();
    const [stored] = await storedBalls(ball!.seq - 1);
    expect(stored!.commentary).toBe(templateCommentary(ball!));
  });

  it('never delays the ball: a model that never answers does not hold back the feed', async () => {
    ctx.llm.handler = () => new Promise<string>(() => {});
    const since = (await storedBalls(0)).length;
    const client = await connect(`${ctx.wsUrl}/ws?matchId=demo&since=${since}`, [
      'ball',
      'commentary',
    ]);
    const started = Date.now();
    const [ball] = await ctx.engine.deliver('demo', 1);
    await client.waitFor(1);
    expect(Date.now() - started).toBeLessThan(500);
    expect(client.messages[0]).toMatchObject({ type: 'ball', seq: ball!.seq });
    client.ws.close();
  });
});

describe('templateCommentary', () => {
  const base: Ball = {
    matchId: 'demo',
    seq: 1,
    innings: 1,
    over: 0,
    ballInOver: 1,
    legal: true,
    runs: 0,
    extras: 0,
    extraType: null,
    wicket: false,
    batter: 'R. Verma',
    bowler: 'I. Sethi',
    commentary: null,
    scoreboard: {
      innings: 1,
      battingTeam: 'A',
      runs: 12,
      wickets: 1,
      overs: '1.2',
      legalBalls: 8,
      runRate: 9,
    },
    createdAt: '2024-01-01T00:00:00.000Z',
  };

  it.each([
    [{ wicket: true }, 'WICKET! I. Sethi gets R. Verma. 12/1 after 1.2 overs.'],
    [{ runs: 6 }, 'SIX! R. Verma sends I. Sethi over the rope. 12/1 after 1.2 overs.'],
    [{ runs: 4 }, 'FOUR! R. Verma finds the boundary off I. Sethi. 12/1 after 1.2 overs.'],
    [{ runs: 0 }, 'Dot ball. R. Verma sees off I. Sethi. 12/1 after 1.2 overs.'],
    [{ runs: 2 }, 'R. Verma takes 2 off I. Sethi. 12/1 after 1.2 overs.'],
    [
      { legal: false, extras: 1, extraType: 'wide' as const },
      'Wide from I. Sethi, 1 extra. 12/1 after 1.2 overs.',
    ],
    [
      { legal: false, runs: 2, extras: 1, extraType: 'noball' as const },
      'No ball from I. Sethi, 3 off it. 12/1 after 1.2 overs.',
    ],
  ])('describes %j', (change, line) => {
    expect(templateCommentary({ ...base, ...change })).toBe(line);
  });
});
