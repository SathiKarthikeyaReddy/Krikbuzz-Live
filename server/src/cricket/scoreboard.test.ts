import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  EMPTY_SCORE,
  formatOvers,
  isInningsComplete,
  runRate,
  toScoreboard,
  type Delivery,
} from './scoreboard.js';

const legal = (runs: number, wicket = false): Delivery => ({
  runs,
  extras: 0,
  legal: true,
  wicket,
});
const wide: Delivery = { runs: 0, extras: 1, legal: false, wicket: false };
const noBall = (runs: number): Delivery => ({ runs, extras: 1, legal: false, wicket: false });

describe('applyDelivery', () => {
  it('adds bat runs and extras to the total', () => {
    const score = [legal(4), wide, noBall(6)].reduce(applyDelivery, EMPTY_SCORE);
    expect(score).toEqual({ runs: 12, wickets: 0, legalBalls: 1 });
  });

  it('counts wickets and only legal balls', () => {
    const score = [legal(0, true), wide, legal(1)].reduce(applyDelivery, EMPTY_SCORE);
    expect(score).toEqual({ runs: 2, wickets: 1, legalBalls: 2 });
  });
});

describe('overs', () => {
  it.each([
    [0, '0.0'],
    [5, '0.5'],
    [6, '1.0'],
    [22, '3.4'],
    [30, '5.0'],
  ])('formats %i legal balls as %s', (balls, expected) => {
    expect(formatOvers(balls)).toBe(expected);
  });

  it('does not advance the over on wides and no balls', () => {
    const balls = [
      legal(1),
      wide,
      wide,
      noBall(0),
      legal(0),
      legal(2),
      legal(0),
      legal(1),
      legal(0),
      legal(3),
    ];
    const score = balls.reduce(applyDelivery, EMPTY_SCORE);
    expect(toScoreboard(1, 'A', score).overs).toBe('1.1');
    expect(score.legalBalls).toBe(7);
  });
});

describe('runRate', () => {
  it('is zero before the first legal ball', () => {
    expect(runRate(1, 0)).toBe(0);
  });

  it('is runs per over rounded to two decimals', () => {
    expect(runRate(45, 24)).toBe(11.25);
    expect(runRate(10, 7)).toBe(8.57);
  });
});

describe('toScoreboard', () => {
  it('combines totals, overs and run rate', () => {
    const board = toScoreboard(2, 'Team B', { runs: 30, wickets: 2, legalBalls: 22 });
    expect(board).toEqual({
      innings: 2,
      battingTeam: 'Team B',
      runs: 30,
      wickets: 2,
      overs: '3.4',
      legalBalls: 22,
      runRate: 8.18,
    });
  });
});

describe('isInningsComplete', () => {
  it('ends when the overs are bowled', () => {
    expect(isInningsComplete({ runs: 0, wickets: 0, legalBalls: 29 }, 5)).toBe(false);
    expect(isInningsComplete({ runs: 0, wickets: 0, legalBalls: 30 }, 5)).toBe(true);
  });

  it('ends when ten wickets have fallen', () => {
    expect(isInningsComplete({ runs: 0, wickets: 10, legalBalls: 12 }, 5)).toBe(true);
  });
});
