import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getMatch, getLastBall } from './balls.js';
import { scorePrediction } from './predictions/buckets.js';
import { PredictionScorer } from './predictions/scorer.js';
import { nextOpenOver } from './predictions/store.js';
import { createTestContext, type TestContext } from './testing/context.js';
import { signUpFan, type TestFan } from './testing/users.js';
import { connect } from './testing/ws.js';

let ctx: TestContext;
let fans: TestFan[];
beforeAll(async () => {
  ctx = await createTestContext(5);
  fans = await Promise.all(
    ['Asha', 'Bilal', 'Chitra', 'Dev'].map((n) => signUpFan(ctx.baseUrl, n)),
  );
});
afterAll(() => ctx.close());

const predict = (fan: TestFan | null, body: unknown, matchId = 'demo') => {
  const req = request(ctx.baseUrl).post(`/api/matches/${matchId}/predictions`);
  return (fan ? req.set(fan.auth) : req).send(body as object);
};
const leaderboard = () => request(ctx.baseUrl).get('/api/matches/demo/leaderboard');

describe('POST /api/matches/:id/predictions', () => {
  it('needs a token', async () => {
    expect((await predict(null, { innings: 1, over: 0, bucket: '0-5' })).status).toBe(401);
  });

  it.each([
    [{ innings: 1, over: 0, bucket: '5-9' }],
    [{ innings: 1, over: -1, bucket: '0-5' }],
    [{ innings: 0, over: 0, bucket: '0-5' }],
    [{ innings: '1', over: 0, bucket: '0-5' }],
    [{ innings: 1, over: 0 }],
  ])('rejects invalid input %j', async (body) => {
    const res = await predict(fans[0]!, body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_input');
  });

  it('404s for an unknown match', async () => {
    expect((await predict(fans[0]!, { innings: 1, over: 0, bucket: '0-5' }, 'nope')).status).toBe(
      404,
    );
  });

  it('accepts one prediction per fan for the next over', async () => {
    const buckets = ['0-5', '6-10', '11+'];
    for (const [i, bucket] of buckets.entries()) {
      const res = await predict(fans[i]!, { innings: 1, over: 0, bucket });
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ prediction: { innings: 1, over: 0, bucket } });
    }
  });

  it('rejects a second prediction for the same over with 409', async () => {
    const res = await predict(fans[0]!, { innings: 1, over: 0, bucket: '11+' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('already_predicted');
  });

  it('rejects an over that is not the next one with 409', async () => {
    for (const body of [
      { innings: 1, over: 1, bucket: '0-5' },
      { innings: 2, over: 0, bucket: '0-5' },
    ]) {
      const res = await predict(fans[3]!, body);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('over_not_open');
    }
  });

  it('locks an over once its first ball is bowled', async () => {
    await ctx.engine.deliver('demo', 1);
    const res = await predict(fans[3]!, { innings: 1, over: 0, bucket: '0-5' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('over_locked');
  });

  it('opens the following over while the current one is in progress', async () => {
    const res = await predict(fans[3]!, { innings: 1, over: 1, bucket: '6-10' });
    expect(res.status).toBe(201);
  });
});

describe('GET /api/matches/:id/predictions/mine', () => {
  const mine = (fan: TestFan | null, matchId = 'demo') => {
    const req = request(ctx.baseUrl).get(`/api/matches/${matchId}/predictions/mine`);
    return fan ? req.set(fan.auth) : req;
  };

  it('needs a token', async () => {
    expect((await mine(null)).status).toBe(401);
  });

  it('404s for an unknown match', async () => {
    expect((await mine(fans[0]!, 'nope')).status).toBe(404);
  });

  it("lists only the caller's predictions, oldest over first, unscored ones with null points", async () => {
    expect((await mine(fans[0]!)).body).toEqual({
      predictions: [{ innings: 1, over: 0, bucket: '0-5', points: null }],
    });
    expect((await mine(fans[3]!)).body).toEqual({
      predictions: [{ innings: 1, over: 1, bucket: '6-10', points: null }],
    });
  });
});

describe('scoring and the leaderboard', () => {
  it('scores 10, 3 or 0 after the over, updates the leaderboard and pushes it over WebSocket', async () => {
    const client = await connect(`${ctx.wsUrl}/ws?matchId=demo&since=999`, ['leaderboard']);
    expect((await leaderboard()).body.leaderboard).toEqual([]);

    await ctx.engine.deliver('demo', 8);
    await ctx.settle();

    const balls = (await request(ctx.baseUrl).get('/api/matches/demo/balls')).body.balls as Array<{
      over: number;
      runs: number;
      extras: number;
    }>;
    const overRuns = balls.filter((b) => b.over === 0).reduce((s, b) => s + b.runs + b.extras, 0);

    const board = (await leaderboard()).body.leaderboard as Array<{
      rank: number;
      userId: string;
      name: string;
      points: number;
      scored: number;
    }>;
    const byName = new Map(board.map((e) => [e.name, e]));
    expect(byName.get('Asha')).toMatchObject({
      points: scorePrediction('0-5', overRuns),
      scored: 1,
    });
    expect(byName.get('Bilal')).toMatchObject({ points: scorePrediction('6-10', overRuns) });
    expect(byName.get('Chitra')).toMatchObject({ points: scorePrediction('11+', overRuns) });
    expect(byName.has('Dev')).toBe(false); // Dev's over-1 prediction is not scored yet
    expect(board.map((e) => e.points)).toEqual(
      [...board.map((e) => e.points)].sort((a, b) => b - a),
    );
    expect(board[0]!.rank).toBe(1);

    const own = (
      await request(ctx.baseUrl).get('/api/matches/demo/predictions/mine').set(fans[0]!.auth)
    ).body.predictions;
    expect(own).toEqual([
      { innings: 1, over: 0, bucket: '0-5', points: scorePrediction('0-5', overRuns) },
    ]);

    await client.waitFor(1);
    expect(client.messages[0]).toMatchObject({ type: 'leaderboard', matchId: 'demo' });
    client.ws.close();
  });

  it('scores each prediction once, however often scoring runs', async () => {
    const before = (await leaderboard()).body;
    const scorer = new PredictionScorer(ctx.db, ctx.bus);
    expect(await scorer.score('demo')).toBe(0);
    expect((await leaderboard()).body).toEqual(before);
  });

  it('scores the next over once it finishes and ranks equal points together', async () => {
    await ctx.engine.deliver('demo', 8);
    await ctx.settle();
    const board = (await leaderboard()).body.leaderboard as Array<{ name: string; rank: number }>;
    expect(board.some((e) => e.name === 'Dev')).toBe(true);
    const ranks = board.map((e) => e.rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });
});

describe('nextOpenOver', () => {
  it('is always the over after the last ball, rolling into the next innings', async () => {
    const match = (await getMatch(ctx.db, 'demo'))!;
    for (let i = 0; i < 70; i++) {
      await ctx.engine.deliver('demo', 1);
      const last = (await getLastBall(ctx.db, 'demo'))!;
      const open = await nextOpenOver(ctx.db, match);
      const inningsEnded =
        last.scoreboard.legalBalls >= match.oversPerInnings * 6 || last.scoreboard.wickets >= 10;
      if (inningsEnded || last.over + 1 >= match.oversPerInnings) {
        expect(open).toEqual({ innings: last.innings + 1, over: 0 });
      } else {
        expect(open).toEqual({ innings: last.innings, over: last.over + 1 });
      }
    }
  });
});
