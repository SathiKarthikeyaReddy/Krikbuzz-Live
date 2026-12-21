import type { ChatMessage } from '../chat.js';
import type { LeaderboardEntry } from '../predictions/leaderboard.js';
import type { InningsSummary } from '../ai/summary.js';

/** Messages pushed to a match room besides balls. They carry no seq and are not replayed. */
export type LiveEvent =
  | { type: 'commentary'; matchId: string; seq: number; text: string }
  | ({ type: 'chat' } & ChatMessage)
  | { type: 'leaderboard'; matchId: string; leaderboard: LeaderboardEntry[] }
  | ({ type: 'summary' } & InningsSummary);
