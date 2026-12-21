import type { Ball, ChatMessage, InningsSummary, LeaderboardEntry } from './types';

/** Balls kept in memory, newest last. Older ones are dropped from the feed, not from the server. */
export const FEED_SIZE = 60;
const CHAT_SIZE = 100;
const SUMMARY_COUNT = 10;

export interface MatchState {
  balls: Ball[];
  /** Highest ball seq seen. A reconnect asks the server for everything after it. */
  lastSeq: number;
  chat: ChatMessage[];
  leaderboard: LeaderboardEntry[];
  summaries: InningsSummary[];
}

export type MatchAction =
  | { type: 'balls'; balls: Ball[] }
  | { type: 'commentary'; seq: number; text: string }
  | { type: 'chat'; messages: ChatMessage[] }
  | { type: 'leaderboard'; leaderboard: LeaderboardEntry[] }
  | { type: 'summaries'; summaries: InningsSummary[] };

export const initialMatchState: MatchState = {
  balls: [],
  lastSeq: 0,
  chat: [],
  leaderboard: [],
  summaries: [],
};

/** Appends balls newer than lastSeq in seq order. Replays and live frames can overlap safely. */
function addBalls(state: MatchState, incoming: Ball[]): MatchState {
  const fresh = incoming.filter((b) => b.seq > state.lastSeq).sort((a, b) => a.seq - b.seq);
  const added: Ball[] = [];
  for (const ball of fresh) {
    if (ball.seq > (added.at(-1)?.seq ?? state.lastSeq)) added.push(ball);
  }
  if (added.length === 0) return state;
  return {
    ...state,
    balls: [...state.balls, ...added].slice(-FEED_SIZE),
    lastSeq: added[added.length - 1]!.seq,
  };
}

function addChat(state: MatchState, incoming: ChatMessage[]): MatchState {
  const known = new Set(state.chat.map((m) => m.id));
  const fresh = incoming.filter((m) => !known.has(m.id));
  if (fresh.length === 0) return state;
  const chat = [...state.chat, ...fresh].sort((a, b) => a.id - b.id).slice(-CHAT_SIZE);
  return { ...state, chat };
}

function addSummaries(state: MatchState, incoming: InningsSummary[]): MatchState {
  const byInnings = new Map(state.summaries.map((s) => [s.innings, s]));
  for (const summary of incoming) byInnings.set(summary.innings, summary);
  const summaries = [...byInnings.values()].sort((a, b) => a.innings - b.innings);
  return { ...state, summaries: summaries.slice(-SUMMARY_COUNT) };
}

export function matchReducer(state: MatchState, action: MatchAction): MatchState {
  switch (action.type) {
    case 'balls':
      return addBalls(state, action.balls);
    case 'commentary':
      if (!state.balls.some((b) => b.seq === action.seq)) return state;
      return {
        ...state,
        balls: state.balls.map((b) =>
          b.seq === action.seq ? { ...b, commentary: action.text } : b,
        ),
      };
    case 'chat':
      return addChat(state, action.messages);
    case 'leaderboard':
      return { ...state, leaderboard: action.leaderboard };
    case 'summaries':
      return addSummaries(state, action.summaries);
  }
}
