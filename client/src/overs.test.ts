import { describe, expect, it } from 'vitest';
import { ballLabel, ballsLeftInOver, nextOpenOver } from './overs';
import { makeBall } from './testing/fixtures';

describe('nextOpenOver', () => {
  it('opens the first over before any ball', () => {
    expect(nextOpenOver(undefined, 5)).toEqual({ innings: 1, over: 0 });
  });

  it('opens the next over mid-innings', () => {
    expect(nextOpenOver(makeBall(8), 5)).toEqual({ innings: 1, over: 2 });
  });

  it('moves to the next innings after the last over', () => {
    expect(nextOpenOver(makeBall(30), 5)).toEqual({ innings: 2, over: 0 });
  });

  it('moves to the next innings when ten wickets have fallen', () => {
    const ball = makeBall(10);
    ball.scoreboard.wickets = 10;
    expect(nextOpenOver(ball, 5)).toEqual({ innings: 2, over: 0 });
  });
});

describe('ballsLeftInOver', () => {
  it('counts legal balls to the end of the over', () => {
    expect(ballsLeftInOver(makeBall(8))).toBe(4);
    expect(ballsLeftInOver(makeBall(12))).toBe(0);
    expect(ballsLeftInOver(undefined)).toBe(0);
  });
});

describe('ballLabel', () => {
  it('labels wickets, extras and runs', () => {
    expect(ballLabel(makeBall(1, { wicket: true }))).toBe('W');
    expect(ballLabel(makeBall(1, { extraType: 'wide', extras: 1, runs: 0 }))).toBe('Wd');
    expect(ballLabel(makeBall(1, { extraType: 'noball', extras: 1, runs: 2 }))).toBe('2nb');
    expect(ballLabel(makeBall(1, { runs: 4 }))).toBe('4');
  });
});
