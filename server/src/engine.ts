import { getLastBall, getMatch, insertBall, type Ball, type Match } from './balls.js';
import type { Db } from './db.js';
import { nextDelivery, type Rng } from './cricket/delivery.js';
import {
  applyDelivery,
  EMPTY_SCORE,
  isInningsComplete,
  toScoreboard,
  type InningsScore,
} from './cricket/scoreboard.js';
import type { BallBus } from './realtime/bus.js';
import { HttpError } from './errors.js';

const LINEUPS = {
  a: [
    'R. Verma',
    'A. Kulkarni',
    'S. Iyer',
    'K. Rao',
    'D. Menon',
    'V. Singh',
    'P. Nair',
    'M. Das',
    'T. Bose',
    'N. Joshi',
    'H. Khan',
  ],
  b: [
    'I. Sethi',
    'L. Pillai',
    'G. Reddy',
    'O. Mehta',
    'B. Ghosh',
    'J. Kapoor',
    'C. Naidu',
    'F. Ali',
    'U. Shah',
    'Y. Patil',
    'Z. Hegde',
  ],
} as const;

/**
 * Creates deliveries for a match, one at a time, and publishes each after it is stored.
 * Innings numbers keep increasing forever; odd innings are batted by team A.
 * Calls for the same match are serialised so seq values never collide.
 */
export class MatchEngine {
  private readonly tails = new Map<string, Promise<unknown>>();

  constructor(
    private readonly db: Db,
    private readonly bus: BallBus,
    private readonly rng: Rng = Math.random,
  ) {}

  deliver(matchId: string, count = 1): Promise<Ball[]> {
    const run = (this.tails.get(matchId) ?? Promise.resolve()).then(async () => {
      const match = await getMatch(this.db, matchId);
      if (!match) throw new HttpError(404, 'match_not_found', `Match ${matchId} does not exist`);
      const balls: Ball[] = [];
      for (let i = 0; i < count; i++) balls.push(await this.deliverOne(match));
      return balls;
    });
    this.tails.set(
      matchId,
      run.catch(() => undefined),
    );
    return run;
  }

  private async deliverOne(match: Match): Promise<Ball> {
    const last = await getLastBall(this.db, match.id);
    let innings = last?.innings ?? 1;
    let score: InningsScore = last
      ? {
          runs: last.scoreboard.runs,
          wickets: last.scoreboard.wickets,
          legalBalls: last.scoreboard.legalBalls,
        }
      : EMPTY_SCORE;
    if (last && isInningsComplete(score, match.oversPerInnings)) {
      innings += 1;
      score = EMPTY_SCORE;
    }

    const teamAbatting = innings % 2 === 1;
    const batting = teamAbatting ? LINEUPS.a : LINEUPS.b;
    const fielding = teamAbatting ? LINEUPS.b : LINEUPS.a;
    const delivery = nextDelivery(score, batting, fielding, this.rng);
    const after = applyDelivery(score, delivery);
    const stored = await insertBall(this.db, {
      matchId: match.id,
      seq: (last?.seq ?? 0) + 1,
      innings,
      ...delivery,
      scoreboard: toScoreboard(innings, teamAbatting ? match.teamA : match.teamB, after),
    });
    await this.bus.publish(stored);
    return stored;
  }
}
