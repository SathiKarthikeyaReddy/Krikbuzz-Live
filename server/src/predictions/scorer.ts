import type { Db } from '../db.js';
import type { LiveBus } from '../realtime/bus.js';
import { TaskTracker } from '../tasks.js';
import { scorePrediction, type Bucket } from './buckets.js';
import { getLeaderboard } from './leaderboard.js';

interface PendingRow {
  id: string | number;
  bucket: Bucket;
  total: number;
}

/**
 * An unscored prediction is ready when its over has finished (six legal balls were bowled, or a
 * later over or innings has started). Overs that were never bowled (the innings ended first) have
 * no balls and stay unscored.
 */
const PENDING_FINISHED_OVERS = `
  SELECT p.id, p.bucket,
         (SELECT COALESCE(SUM(b.runs + b.extras), 0)::int FROM balls b
           WHERE b.match_id = p.match_id AND b.innings = p.innings AND b.over = p.over) AS total
    FROM predictions p
   WHERE p.match_id = $1 AND p.points IS NULL
     AND EXISTS (SELECT 1 FROM balls b
                  WHERE b.match_id = p.match_id AND b.innings = p.innings AND b.over = p.over)
     AND (EXISTS (SELECT 1 FROM balls b
                   WHERE b.match_id = p.match_id AND b.innings = p.innings AND b.over = p.over
                     AND b.legal AND b.ball_in_over = 6)
          OR EXISTS (SELECT 1 FROM balls b
                      WHERE b.match_id = p.match_id AND (b.innings, b.over) > (p.innings, p.over)))`;

/** Scores predictions after each ball and pushes the new leaderboard when any points were awarded. */
export class PredictionScorer {
  private readonly tasks = new TaskTracker();
  private readonly unsubscribe: () => void;

  constructor(
    private readonly db: Db,
    private readonly bus: LiveBus,
  ) {
    this.unsubscribe = bus.subscribe((ball) =>
      this.tasks.run('Prediction scoring', async () => {
        await this.score(ball.matchId);
      }),
    );
  }

  idle(): Promise<void> {
    return this.tasks.idle();
  }

  /** Stops listening for balls and waits for work already started. */
  async stop(): Promise<void> {
    this.unsubscribe();
    await this.tasks.idle();
  }

  /**
   * Awards points to every prediction whose over has finished. Safe to repeat or run twice at once:
   * the update is a single statement that only touches unscored rows, and points are a pure
   * function of the stored balls. Returns how many predictions were scored.
   */
  async score(matchId: string): Promise<number> {
    const { rows } = await this.db.query<PendingRow>(PENDING_FINISHED_OVERS, [matchId]);
    if (rows.length === 0) return 0;
    const { rows: updated } = await this.db.query(
      `UPDATE predictions p SET points = v.points
         FROM unnest($1::bigint[], $2::int[]) AS v(id, points)
        WHERE p.id = v.id AND p.points IS NULL
        RETURNING p.id`,
      [rows.map((r) => r.id), rows.map((r) => scorePrediction(r.bucket, r.total))],
    );
    if (updated.length > 0) {
      await this.bus.publishEvent({
        type: 'leaderboard',
        matchId,
        leaderboard: await getLeaderboard(this.db, matchId),
      });
    }
    return updated.length;
  }
}
