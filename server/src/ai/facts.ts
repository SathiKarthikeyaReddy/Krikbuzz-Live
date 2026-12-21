import type { Match } from '../balls.js';
import type { Db } from '../db.js';
import {
  formatOvers,
  isInningsComplete,
  runRate,
  type InningsScore,
} from '../cricket/scoreboard.js';

export interface BatterFacts {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
}

export interface BowlerFacts {
  name: string;
  wickets: number;
  runsConceded: number;
  overs: string;
}

/** Everything the AI may say about one innings. All values are computed from stored balls. */
export interface InningsFacts {
  innings: number;
  battingTeam: string;
  status: 'in progress' | 'completed';
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  extras: number;
  fours: number;
  sixes: number;
  batters: BatterFacts[];
  bowlers: BowlerFacts[];
}

export interface MatchFacts {
  match: { teamA: string; teamB: string; oversPerInnings: number };
  innings: InningsFacts[];
}

interface TotalsRow {
  batting_team: string;
  runs: number;
  wickets: number;
  legal_balls: number;
  extras: number;
  fours: number;
  sixes: number;
}

interface BatterRow {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
}

interface BowlerRow {
  name: string;
  wickets: number;
  runs_conceded: number;
  legal_balls: number;
}

/** Facts for one innings, or null when no ball of it exists. */
export async function loadInningsFacts(
  db: Db,
  match: Match,
  innings: number,
): Promise<InningsFacts | null> {
  const params = [match.id, innings];
  const { rows: totals } = await db.query<TotalsRow>(
    `SELECT (SELECT batting_team FROM balls WHERE match_id = $1 AND innings = $2 ORDER BY seq DESC LIMIT 1) AS batting_team,
            COALESCE(SUM(runs + extras), 0)::int AS runs,
            COUNT(*) FILTER (WHERE wicket)::int AS wickets,
            COUNT(*) FILTER (WHERE legal)::int AS legal_balls,
            COALESCE(SUM(extras), 0)::int AS extras,
            COUNT(*) FILTER (WHERE runs = 4)::int AS fours,
            COUNT(*) FILTER (WHERE runs = 6)::int AS sixes
       FROM balls WHERE match_id = $1 AND innings = $2`,
    params,
  );
  const total = totals[0];
  if (!total?.batting_team) return null;

  const { rows: batters } = await db.query<BatterRow>(
    `SELECT batter AS name, SUM(runs)::int AS runs,
            COUNT(*) FILTER (WHERE extra_type IS DISTINCT FROM 'wide')::int AS balls,
            COUNT(*) FILTER (WHERE runs = 4)::int AS fours,
            COUNT(*) FILTER (WHERE runs = 6)::int AS sixes
       FROM balls WHERE match_id = $1 AND innings = $2
      GROUP BY batter ORDER BY runs DESC, balls ASC, name`,
    params,
  );
  const { rows: bowlers } = await db.query<BowlerRow>(
    `SELECT bowler AS name, COUNT(*) FILTER (WHERE wicket)::int AS wickets,
            SUM(runs + extras)::int AS runs_conceded,
            COUNT(*) FILTER (WHERE legal)::int AS legal_balls
       FROM balls WHERE match_id = $1 AND innings = $2
      GROUP BY bowler ORDER BY wickets DESC, runs_conceded ASC, name`,
    params,
  );

  const score: InningsScore = {
    runs: total.runs,
    wickets: total.wickets,
    legalBalls: total.legal_balls,
  };
  return {
    innings,
    battingTeam: total.batting_team,
    status: isInningsComplete(score, match.oversPerInnings) ? 'completed' : 'in progress',
    runs: total.runs,
    wickets: total.wickets,
    overs: formatOvers(total.legal_balls),
    runRate: runRate(total.runs, total.legal_balls),
    extras: total.extras,
    fours: total.fours,
    sixes: total.sixes,
    batters,
    bowlers: bowlers.map((b) => ({
      name: b.name,
      wickets: b.wickets,
      runsConceded: b.runs_conceded,
      overs: formatOvers(b.legal_balls),
    })),
  };
}

/**
 * Facts the "Ask the match" feature may use: the innings in progress and the one before it.
 * The demo match never ends, so older innings are left out to keep the prompt small.
 */
export async function loadMatchFacts(db: Db, match: Match): Promise<MatchFacts> {
  const { rows } = await db.query<{ innings: number | null }>(
    'SELECT MAX(innings)::int AS innings FROM balls WHERE match_id = $1',
    [match.id],
  );
  const latest = rows[0]?.innings ?? 0;
  const innings: InningsFacts[] = [];
  for (let n = Math.max(1, latest - 1); n <= latest; n++) {
    const facts = await loadInningsFacts(db, match, n);
    if (facts) innings.push(facts);
  }
  return {
    match: { teamA: match.teamA, teamB: match.teamB, oversPerInnings: match.oversPerInnings },
    innings,
  };
}
