export interface Scoreboard {
  innings: number;
  battingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  legalBalls: number;
  runRate: number;
}

export interface Ball {
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  legal: boolean;
  runs: number;
  extras: number;
  extraType: 'wide' | 'noball' | null;
  wicket: boolean;
  batter: string;
  bowler: string;
  commentary: string | null;
  scoreboard: Scoreboard;
  createdAt: string;
}

export interface Match {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  oversPerInnings: number;
  lastSeq: number;
  scoreboard: Scoreboard | null;
}

export interface MyPrediction {
  innings: number;
  over: number;
  bucket: Bucket;
  /** Null until the over has finished and been scored. */
  points: number | null;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}

export interface ChatMessage {
  id: number;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  scored: number;
}

export interface InningsSummary {
  matchId: string;
  innings: number;
  summary: string;
  highlights: [string, string, string];
  createdAt: string;
}

export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];

/** Frames the server pushes over /ws. */
export type ServerMessage =
  | ({ type: 'ball' } & Ball)
  | { type: 'commentary'; matchId: string; seq: number; text: string }
  | ({ type: 'chat' } & ChatMessage)
  | { type: 'leaderboard'; matchId: string; leaderboard: LeaderboardEntry[] }
  | ({ type: 'summary' } & InningsSummary);
