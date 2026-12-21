export interface InningsScore {
  runs: number;
  wickets: number;
  legalBalls: number;
}

export interface Delivery {
  runs: number;
  extras: number;
  legal: boolean;
  wicket: boolean;
}

export interface Scoreboard {
  innings: number;
  battingTeam: string;
  runs: number;
  wickets: number;
  /** Completed overs and legal balls in the current over, e.g. "3.4". */
  overs: string;
  legalBalls: number;
  /** Runs per over, rounded to two decimals. */
  runRate: number;
}

export const EMPTY_SCORE: InningsScore = { runs: 0, wickets: 0, legalBalls: 0 };

export const BALLS_PER_OVER = 6;
export const MAX_WICKETS = 10;

export function applyDelivery(score: InningsScore, d: Delivery): InningsScore {
  return {
    runs: score.runs + d.runs + d.extras,
    wickets: score.wickets + (d.wicket ? 1 : 0),
    legalBalls: score.legalBalls + (d.legal ? 1 : 0),
  };
}

export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

export function runRate(runs: number, legalBalls: number): number {
  if (legalBalls === 0) return 0;
  return Math.round(((runs * BALLS_PER_OVER) / legalBalls) * 100) / 100;
}

export function toScoreboard(
  innings: number,
  battingTeam: string,
  score: InningsScore,
): Scoreboard {
  return {
    innings,
    battingTeam,
    runs: score.runs,
    wickets: score.wickets,
    overs: formatOvers(score.legalBalls),
    legalBalls: score.legalBalls,
    runRate: runRate(score.runs, score.legalBalls),
  };
}

export function isInningsComplete(score: InningsScore, oversPerInnings: number): boolean {
  return score.legalBalls >= oversPerInnings * BALLS_PER_OVER || score.wickets >= MAX_WICKETS;
}
