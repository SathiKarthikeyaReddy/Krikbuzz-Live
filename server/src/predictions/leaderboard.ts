import type { Db } from '../db.js';

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  /** Predictions that have been scored. */
  scored: number;
}

const LEADERBOARD_SIZE = 50;

/** Top fans of a match by points. Equal points share a rank. */
export async function getLeaderboard(db: Db, matchId: string): Promise<LeaderboardEntry[]> {
  const { rows } = await db.query<{
    rank: number;
    user_id: string;
    name: string;
    points: number;
    scored: number;
  }>(
    `SELECT RANK() OVER (ORDER BY SUM(p.points) DESC)::int AS rank,
            u.id AS user_id, u.name, SUM(p.points)::int AS points, COUNT(*)::int AS scored
       FROM predictions p JOIN users u ON u.id = p.user_id
      WHERE p.match_id = $1 AND p.points IS NOT NULL
      GROUP BY u.id, u.name
      ORDER BY points DESC, u.name, u.id
      LIMIT $2`,
    [matchId, LEADERBOARD_SIZE],
  );
  return rows.map((r) => ({
    rank: r.rank,
    userId: r.user_id,
    name: r.name,
    points: r.points,
    scored: r.scored,
  }));
}
