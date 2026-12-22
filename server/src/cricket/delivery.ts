import { BALLS_PER_OVER, type InningsScore } from './scoreboard.js';

export type Rng = () => number;

export interface NextDelivery {
  over: number;
  ballInOver: number;
  legal: boolean;
  runs: number;
  extras: number;
  extraType: 'wide' | 'noball' | null;
  wicket: boolean;
  batter: string;
  bowler: string;
}

const BAT_RUNS: ReadonlyArray<readonly [runs: number, weight: number]> = [
  [0, 30],
  [1, 30],
  [2, 10],
  [3, 2],
  [4, 18],
  [6, 10],
];
const WIDE_CHANCE = 0.04;
const NO_BALL_CHANCE = 0.02;
const WICKET_CHANCE = 0.05;

const BOWLERS_USED = 5;

function weighted(rng: Rng, table: ReadonlyArray<readonly [number, number]>): number {
  const total = table.reduce((sum, [, w]) => sum + w, 0);
  let pick = rng() * total;
  for (const [value, weight] of table) {
    pick -= weight;
    if (pick < 0) return value;
  }
  return table[table.length - 1]![0];
}

/**
 * Generates the next delivery of an innings from its running score.
 * The batting side is a lineup of 11; the two batters at the crease are the
 * players at index `wickets` and `wickets + 1`. A dismissal always removes the
 * first of the two, so a dismissed batter never returns.
 */
export function nextDelivery(
  score: InningsScore,
  batting: readonly string[],
  fielding: readonly string[],
  rng: Rng,
): NextDelivery {
  const over = Math.floor(score.legalBalls / BALLS_PER_OVER);
  const ballInOver = (score.legalBalls % BALLS_PER_OVER) + 1;
  const bowlerPool = fielding.slice(-BOWLERS_USED);
  const bowler = bowlerPool[over % bowlerPool.length]!;
  const atCrease = (offset: number) =>
    batting[Math.min(score.wickets + offset, batting.length - 1)]!;

  const roll = rng();
  if (roll < WIDE_CHANCE) {
    return {
      over,
      ballInOver,
      legal: false,
      runs: 0,
      extras: 1,
      extraType: 'wide',
      wicket: false,
      batter: atCrease(rng() < 0.5 ? 0 : 1),
      bowler,
    };
  }
  if (roll < WIDE_CHANCE + NO_BALL_CHANCE) {
    const runs = weighted(rng, BAT_RUNS);
    return {
      over,
      ballInOver,
      legal: false,
      runs,
      extras: 1,
      extraType: 'noball',
      wicket: false,
      batter: atCrease(rng() < 0.5 ? 0 : 1),
      bowler,
    };
  }
  if (roll < WIDE_CHANCE + NO_BALL_CHANCE + WICKET_CHANCE) {
    return {
      over,
      ballInOver,
      legal: true,
      runs: 0,
      extras: 0,
      extraType: null,
      wicket: true,
      batter: atCrease(0),
      bowler,
    };
  }
  const runs = weighted(rng, BAT_RUNS);
  return {
    over,
    ballInOver,
    legal: true,
    runs,
    extras: 0,
    extraType: null,
    wicket: false,
    batter: atCrease(rng() < 0.5 ? 0 : 1),
    bowler,
  };
}
