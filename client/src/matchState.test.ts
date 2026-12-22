import { describe, expect, it } from 'vitest';
import { FEED_SIZE, initialMatchState, matchReducer } from './matchState';
import { makeBall } from './testing/fixtures';

const balls = (...seqs: number[]) => seqs.map((seq) => makeBall(seq));

describe('matchReducer balls', () => {
  it('appends balls in seq order and tracks the last seq', () => {
    const state = matchReducer(initialMatchState, { type: 'balls', balls: balls(3, 1, 2) });
    expect(state.balls.map((b) => b.seq)).toEqual([1, 2, 3]);
    expect(state.lastSeq).toBe(3);
  });

  it('drops balls it has already seen, so a replay overlapping live frames adds no duplicates', () => {
    let state = matchReducer(initialMatchState, { type: 'balls', balls: balls(1, 2, 3) });
    state = matchReducer(state, { type: 'balls', balls: balls(2, 3, 4, 5) });
    expect(state.balls.map((b) => b.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  it('ignores a repeated seq inside one batch', () => {
    const state = matchReducer(initialMatchState, { type: 'balls', balls: balls(1, 1, 2) });
    expect(state.balls.map((b) => b.seq)).toEqual([1, 2]);
  });

  it('returns the same state when nothing is new', () => {
    const state = matchReducer(initialMatchState, { type: 'balls', balls: balls(1) });
    expect(matchReducer(state, { type: 'balls', balls: balls(1) })).toBe(state);
  });

  it('keeps only the newest balls but remembers the last seq', () => {
    const many = balls(...Array.from({ length: FEED_SIZE + 10 }, (_, i) => i + 1));
    const state = matchReducer(initialMatchState, { type: 'balls', balls: many });
    expect(state.balls).toHaveLength(FEED_SIZE);
    expect(state.balls[0]!.seq).toBe(11);
    expect(state.lastSeq).toBe(FEED_SIZE + 10);
  });
});

describe('matchReducer other events', () => {
  it('attaches commentary to its ball and ignores unknown seqs', () => {
    let state = matchReducer(initialMatchState, { type: 'balls', balls: balls(1, 2) });
    state = matchReducer(state, { type: 'commentary', seq: 2, text: 'Cracked away' });
    state = matchReducer(state, { type: 'commentary', seq: 99, text: 'Lost' });
    expect(state.balls.map((b) => b.commentary)).toEqual([null, 'Cracked away']);
  });

  it('merges chat by id in order', () => {
    const message = (id: number) => ({
      id,
      matchId: 'demo',
      userId: 'u',
      userName: 'Fan',
      text: `m${id}`,
      createdAt: '2025-01-01T00:00:00Z',
    });
    let state = matchReducer(initialMatchState, { type: 'chat', messages: [message(2)] });
    state = matchReducer(state, { type: 'chat', messages: [message(1), message(2)] });
    expect(state.chat.map((m) => m.id)).toEqual([1, 2]);
  });

  it('keeps one summary per innings', () => {
    const summary = (innings: number, text: string) => ({
      matchId: 'demo',
      innings,
      summary: text,
      highlights: ['a', 'b', 'c'] as [string, string, string],
      createdAt: '2025-01-01T00:00:00Z',
    });
    let state = matchReducer(initialMatchState, {
      type: 'summaries',
      summaries: [summary(1, 'first')],
    });
    state = matchReducer(state, { type: 'summaries', summaries: [summary(1, 'again')] });
    expect(state.summaries.map((s) => s.summary)).toEqual(['again']);
  });
});
