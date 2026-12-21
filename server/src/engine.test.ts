import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listBallsAfter } from './balls.js';
import { MatchEngine } from './engine.js';
import { LocalBus } from './realtime/bus.js';
import { createTestDb, seededRng } from './testing/context.js';
import { seed } from './migrate.js';
import type { Db } from './db.js';

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
  await seed(db, {});
});
afterEach(() => db.close());

describe('MatchEngine', () => {
  it('stores balls with consecutive seq and publishes each after it is stored', async () => {
    const bus = new LocalBus();
    const seenInDb: boolean[] = [];
    bus.subscribe((ball) => {
      void listBallsAfter(db, 'demo', ball.seq - 1).then((rows) =>
        seenInDb.push(rows[0]?.seq === ball.seq),
      );
    });
    const engine = new MatchEngine(db, bus, seededRng(7));
    const balls = await engine.deliver('demo', 10);
    expect(balls.map((b) => b.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seenInDb).toEqual(Array(10).fill(true));
  });

  it('keeps scoreboard totals equal to the sum of the deliveries, per innings', async () => {
    const engine = new MatchEngine(db, new LocalBus(), seededRng(42));
    const balls = await engine.deliver('demo', 150);
    for (const innings of new Set(balls.map((b) => b.innings))) {
      const inns = balls.filter((b) => b.innings === innings);
      const last = inns[inns.length - 1]!;
      expect(last.scoreboard.runs).toBe(inns.reduce((sum, b) => sum + b.runs + b.extras, 0));
      expect(last.scoreboard.wickets).toBe(inns.filter((b) => b.wicket).length);
      expect(last.scoreboard.legalBalls).toBe(inns.filter((b) => b.legal).length);
    }
  });

  it('ends an innings after its overs and starts the next one, forever', async () => {
    const engine = new MatchEngine(db, new LocalBus(), seededRng(3));
    const balls = await engine.deliver('demo', 120);
    const innings = [...new Set(balls.map((b) => b.innings))];
    expect(innings.length).toBeGreaterThanOrEqual(3);
    expect(innings).toEqual(innings.map((_, i) => i + 1));
    for (const n of innings.slice(0, -1)) {
      const last = balls.filter((b) => b.innings === n).at(-1)!;
      expect(last.scoreboard.legalBalls === 30 || last.scoreboard.wickets === 10).toBe(true);
    }
    expect(balls.every((b) => b.over < 5 && b.ballInOver >= 1 && b.ballInOver <= 6)).toBe(true);
  });

  it('alternates the batting team between innings', async () => {
    const engine = new MatchEngine(db, new LocalBus(), seededRng(5));
    const balls = await engine.deliver('demo', 100);
    const teams = new Map(balls.map((b) => [b.innings, b.scoreboard.battingTeam]));
    expect(teams.get(1)).toBe('Mumbai Mavericks');
    expect(teams.get(2)).toBe('Chennai Chargers');
    expect(teams.get(3)).toBe('Mumbai Mavericks');
  });

  it('resumes from the stored balls with a fresh engine', async () => {
    await new MatchEngine(db, new LocalBus(), seededRng(9)).deliver('demo', 20);
    const more = await new MatchEngine(db, new LocalBus(), seededRng(10)).deliver('demo', 5);
    expect(more.map((b) => b.seq)).toEqual([21, 22, 23, 24, 25]);
  });

  it('never dismisses a batter twice', async () => {
    const engine = new MatchEngine(db, new LocalBus(), seededRng(11));
    const balls = await engine.deliver('demo', 300);
    const out = balls.filter((b) => b.wicket).map((b) => `${b.innings}:${b.batter}`);
    expect(new Set(out).size).toBe(out.length);
  });

  it('keeps seq unique when deliveries are requested concurrently', async () => {
    const engine = new MatchEngine(db, new LocalBus(), seededRng(2));
    const batches = await Promise.all([
      engine.deliver('demo', 5),
      engine.deliver('demo', 5),
      engine.deliver('demo', 5),
    ]);
    const seqs = batches
      .flat()
      .map((b) => b.seq)
      .sort((a, b) => a - b);
    expect(seqs).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  });

  it('assigns every seq once when two instances deliver to the same match at the same time', async () => {
    const first = new MatchEngine(db, new LocalBus(), seededRng(21));
    const second = new MatchEngine(db, new LocalBus(), seededRng(22));
    const [a, b] = await Promise.all([first.deliver('demo', 3), second.deliver('demo', 3)]);
    const seqs = [...a, ...b].map((ball) => ball.seq).sort((x, y) => x - y);
    expect(seqs).toEqual(Array.from({ length: 6 }, (_, i) => i + 1));
    const stored = await listBallsAfter(db, 'demo', 0);
    expect(stored.map((ball) => ball.seq)).toEqual(seqs);
  });

  it('rejects an unknown match', async () => {
    const engine = new MatchEngine(db, new LocalBus());
    await expect(engine.deliver('nope')).rejects.toMatchObject({ status: 404 });
  });
});
