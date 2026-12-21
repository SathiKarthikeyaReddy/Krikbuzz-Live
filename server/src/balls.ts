import type { Db } from './db.js';
import { HttpError } from './errors.js';
import { toScoreboard, type Scoreboard } from './cricket/scoreboard.js';

export interface Ball {
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  legal: boolean;
  runs: number;
  extras: number;
  extraType: 'wide' | 'noball' | null;
  wicket: boolean;
  batter: string;
  bowler: string;
  commentary: string | null;
  scoreboard: Scoreboard;
  createdAt: string;
}

export interface Match {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  oversPerInnings: number;
}

export interface MatchSummary extends Match {
  lastSeq: number;
  scoreboard: Scoreboard | null;
}

export type NewBall = Omit<Ball, 'createdAt' | 'commentary'>;

interface BallRow {
  match_id: string;
  seq: number;
  innings: number;
  batting_team: string;
  over: number;
  ball_in_over: number;
  legal: boolean;
  runs: number;
  extras: number;
  extra_type: 'wide' | 'noball' | null;
  wicket: boolean;
  batter: string;
  bowler: string;
  commentary: string | null;
  innings_runs: number;
  innings_wickets: number;
  innings_legal_balls: number;
  created_at: Date | string;
}

const BALL_COLUMNS = `match_id, seq, innings, batting_team, over, ball_in_over, legal, runs, extras,
  extra_type, wicket, batter, bowler, commentary, innings_runs, innings_wickets,
  innings_legal_balls, created_at`;

/** Largest number of balls a single REST call returns. Clients page with since=<last seq>. */
export const MAX_BALLS_PER_REQUEST = 2000;

function toBall(row: BallRow): Ball {
  return {
    matchId: row.match_id,
    seq: row.seq,
    innings: row.innings,
    over: row.over,
    ballInOver: row.ball_in_over,
    legal: row.legal,
    runs: row.runs,
    extras: row.extras,
    extraType: row.extra_type,
    wicket: row.wicket,
    batter: row.batter,
    bowler: row.bowler,
    commentary: row.commentary,
    scoreboard: toScoreboard(row.innings, row.batting_team, {
      runs: row.innings_runs,
      wickets: row.innings_wickets,
      legalBalls: row.innings_legal_balls,
    }),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function insertBall(db: Db, ball: NewBall): Promise<Ball> {
  const { rows } = await db.query<BallRow>(
    `INSERT INTO balls (match_id, seq, innings, batting_team, over, ball_in_over, legal, runs, extras,
       extra_type, wicket, batter, bowler, innings_runs, innings_wickets, innings_legal_balls)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     RETURNING ${BALL_COLUMNS}`,
    [
      ball.matchId,
      ball.seq,
      ball.innings,
      ball.scoreboard.battingTeam,
      ball.over,
      ball.ballInOver,
      ball.legal,
      ball.runs,
      ball.extras,
      ball.extraType,
      ball.wicket,
      ball.batter,
      ball.bowler,
      ball.scoreboard.runs,
      ball.scoreboard.wickets,
      ball.scoreboard.legalBalls,
    ],
  );
  return toBall(rows[0]!);
}

/** Balls with seq greater than `since`, oldest first. */
export async function listBallsAfter(
  db: Db,
  matchId: string,
  since: number,
  limit = MAX_BALLS_PER_REQUEST,
): Promise<Ball[]> {
  const { rows } = await db.query<BallRow>(
    `SELECT ${BALL_COLUMNS} FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`,
    [matchId, since, limit],
  );
  return rows.map(toBall);
}

export async function getLastBall(db: Db, matchId: string): Promise<Ball | null> {
  const { rows } = await db.query<BallRow>(
    `SELECT ${BALL_COLUMNS} FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1`,
    [matchId],
  );
  return rows[0] ? toBall(rows[0]) : null;
}

interface MatchRow {
  id: string;
  title: string;
  team_a: string;
  team_b: string;
  overs_per_innings: number;
}

function toMatch(row: MatchRow): Match {
  return {
    id: row.id,
    title: row.title,
    teamA: row.team_a,
    teamB: row.team_b,
    oversPerInnings: row.overs_per_innings,
  };
}

export async function getMatch(db: Db, id: string): Promise<Match | null> {
  const { rows } = await db.query<MatchRow>(
    'SELECT id, title, team_a, team_b, overs_per_innings FROM matches WHERE id = $1',
    [id],
  );
  return rows[0] ? toMatch(rows[0]) : null;
}

export async function requireMatch(db: Db, id: string): Promise<Match> {
  const match = await getMatch(db, id);
  if (!match) throw new HttpError(404, 'match_not_found', `Match ${id} does not exist`);
  return match;
}

export async function listMatchSummaries(db: Db): Promise<MatchSummary[]> {
  const matches = await db.query<MatchRow>(
    'SELECT id, title, team_a, team_b, overs_per_innings FROM matches ORDER BY created_at, id',
  );
  return Promise.all(
    matches.rows.map(async (row) => {
      const last = await getLastBall(db, row.id);
      return { ...toMatch(row), lastSeq: last?.seq ?? 0, scoreboard: last?.scoreboard ?? null };
    }),
  );
}
