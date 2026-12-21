import { getLastBall, type Match } from '../balls.js';
import { isInningsComplete } from '../cricket/scoreboard.js';
import type { Db } from '../db.js';
import type { Bucket } from './buckets.js';

export interface OverRef {
  innings: number;
  over: number;
}

/**
 * The only over fans may predict right now: the one after the over being played (or after the
 * last finished one). Predictions for the over in progress or earlier are locked.
 */
export async function nextOpenOver(db: Db, match: Match): Promise<OverRef> {
  const last = await getLastBall(db, match.id);
  if (!last) return { innings: 1, over: 0 };
  const inningsOver =
    isInningsComplete(last.scoreboard, match.oversPerInnings) ||
    last.over + 1 >= match.oversPerInnings;
  return inningsOver
    ? { innings: last.innings + 1, over: 0 }
    : { innings: last.innings, over: last.over + 1 };
}

export type PredictionResult = 'created' | 'duplicate' | 'locked';

/**
 * Stores a prediction unless the over has started or the fan already predicted it. The lock check
 * and the insert are one statement, so a ball arriving at the same moment cannot slip through.
 */
export async function insertPrediction(
  db: Db,
  input: { userId: string; matchId: string; innings: number; over: number; bucket: Bucket },
): Promise<PredictionResult> {
  const { userId, matchId, innings, over, bucket } = input;
  const inserted = await db.query(
    `INSERT INTO predictions (user_id, match_id, innings, over, bucket)
     SELECT $1::uuid, $2::text, $3::int, $4::int, $5::text
      WHERE NOT EXISTS (
        SELECT 1 FROM balls WHERE match_id = $2::text AND (innings, over) >= ($3::int, $4::int))
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [userId, matchId, innings, over, bucket],
  );
  if (inserted.rows.length > 0) return 'created';
  const existing = await db.query(
    'SELECT 1 FROM predictions WHERE user_id = $1 AND match_id = $2 AND innings = $3 AND over = $4',
    [userId, matchId, innings, over],
  );
  return existing.rows.length > 0 ? 'duplicate' : 'locked';
}
