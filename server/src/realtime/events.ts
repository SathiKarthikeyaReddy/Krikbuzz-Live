import { z } from 'zod';
import type { Ball } from '../balls.js';
import type { ChatMessage } from '../chat.js';
import type { LeaderboardEntry } from '../predictions/leaderboard.js';
import type { InningsSummary } from '../ai/summary.js';

/** Messages pushed to a match room besides balls. They carry no seq and are not replayed. */
export type LiveEvent =
  | { type: 'commentary'; matchId: string; seq: number; text: string }
  | ({ type: 'chat' } & ChatMessage)
  | { type: 'leaderboard'; matchId: string; leaderboard: LeaderboardEntry[] }
  | ({ type: 'summary' } & InningsSummary);

const text = z.string();
const count = z.number().int();

const scoreboardShape = z.looseObject({
  innings: count,
  battingTeam: text,
  runs: count,
  wickets: count,
  overs: text,
  legalBalls: count,
  runRate: z.number(),
});

const ballShape = z.looseObject({
  matchId: text,
  seq: count,
  innings: count,
  over: count,
  ballInOver: count,
  legal: z.boolean(),
  runs: count,
  extras: count,
  extraType: z.enum(['wide', 'noball']).nullable(),
  wicket: z.boolean(),
  batter: text,
  bowler: text,
  commentary: text.nullable(),
  scoreboard: scoreboardShape,
  createdAt: text,
});

const eventShape = z.discriminatedUnion('type', [
  z.looseObject({ type: z.literal('commentary'), matchId: text, seq: count, text }),
  z.looseObject({
    type: z.literal('chat'),
    id: count,
    matchId: text,
    userId: text,
    userName: text,
    text,
    createdAt: text,
  }),
  z.looseObject({
    type: z.literal('leaderboard'),
    matchId: text,
    leaderboard: z.array(z.unknown()),
  }),
  z.looseObject({
    type: z.literal('summary'),
    matchId: text,
    innings: count,
    summary: text,
    highlights: z.array(text).length(3),
    createdAt: text,
  }),
]);

/** Runtime check for a ball that arrived from outside this process (Redis). */
export function isBall(value: unknown): value is Ball {
  return ballShape.safeParse(value).success;
}

/** Runtime check for an event that arrived from outside this process (Redis). */
export function isLiveEvent(value: unknown): value is LiveEvent {
  return eventShape.safeParse(value).success;
}
