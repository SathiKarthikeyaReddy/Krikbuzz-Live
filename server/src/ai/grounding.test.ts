import { describe, expect, it } from 'vitest';
import { collectNumbers, isGrounded } from './grounding.js';

const facts = {
  runs: 45,
  overs: '3.4',
  batters: [{ name: 'R. Verma', runs: 23, balls: 14 }],
  limit: { oversPerInnings: 5 },
};

describe('collectNumbers', () => {
  it('finds numbers nested in objects, arrays and strings', () => {
    expect([...collectNumbers(facts)].sort((a, b) => a - b)).toEqual([3.4, 5, 14, 23, 45]);
  });
});

describe('isGrounded', () => {
  it('accepts text whose numbers all come from the facts', () => {
    expect(
      isGrounded('R. Verma made 23 off 14 balls, and the score is 45 after 3.4 overs.', facts),
    ).toBe(true);
  });

  it('accepts text without numbers', () => {
    expect(isGrounded('R. Verma is the top scorer.', facts)).toBe(true);
  });

  it('rejects a number that is not in the facts', () => {
    expect(isGrounded('R. Verma made 24.', facts)).toBe(false);
  });

  it('rejects a derived number', () => {
    expect(isGrounded('That is 68 in total.', facts)).toBe(false);
  });

  it.each(['He hit two sixes.', 'A fifty partnership.', 'Nearly a hundred.'])(
    'rejects spelled-out numbers: %s',
    (text) => {
      expect(isGrounded(text, facts)).toBe(false);
    },
  );

  it.each(['Seven dots in a row.', 'Eleven off the over.', 'Twenty three runs.'])(
    'rejects spelled-out numbers that are not in the facts: %s',
    (text) => {
      expect(isGrounded(text, facts)).toBe(false);
    },
  );

  it('accepts a small spelled-out number that is in the facts', () => {
    expect(isGrounded('A big SIX from R. Verma!', { runs: 6 })).toBe(true);
    expect(isGrounded('Four more to the total.', { runs: 4 })).toBe(true);
    expect(isGrounded('A six!', { runs: 4 })).toBe(false);
  });

  it('does not treat the pronoun "one" as a number', () => {
    expect(isGrounded('No one scored more.', facts)).toBe(true);
  });
});
