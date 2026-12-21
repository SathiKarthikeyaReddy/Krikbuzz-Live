import type { Ball } from './types';

const BALLS_PER_OVER = 6;
const MAX_WICKETS = 10;

export interface OverRef {
  innings: number;
  over: number;
}

/** The only over fans may predict: the one that has not had a ball yet. Mirrors the server rule. */
export function nextOpenOver(last: Ball | undefined, oversPerInnings: number): OverRef {
  if (!last) return { innings: 1, over: 0 };
  const { scoreboard } = last;
  const inningsOver =
    scoreboard.legalBalls >= oversPerInnings * BALLS_PER_OVER ||
    scoreboard.wickets >= MAX_WICKETS ||
    last.over + 1 >= oversPerInnings;
  return inningsOver
    ? { innings: last.innings + 1, over: 0 }
    : { innings: last.innings, over: last.over + 1 };
}

/** Legal balls still to be bowled in the current over; the predicted over starts after them. */
export function ballsLeftInOver(last: Ball | undefined): number {
  const inOver = (last?.scoreboard.legalBalls ?? 0) % BALLS_PER_OVER;
  return inOver === 0 ? 0 : BALLS_PER_OVER - inOver;
}

/** Short label for a ball in the feed: "W", "4", "Wd", "0" and so on. */
export function ballLabel(ball: Ball): string {
  if (ball.wicket) return 'W';
  if (ball.extraType === 'wide') return ball.extras > 1 ? `${ball.extras}wd` : 'Wd';
  if (ball.extraType === 'noball') return ball.runs > 0 ? `${ball.runs}nb` : 'Nb';
  return String(ball.runs);
}
