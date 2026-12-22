import type { Ball, Match } from '../types';

export function makeBall(seq: number, overrides: Partial<Ball> = {}): Ball {
  const legalBalls = seq;
  return {
    matchId: 'demo',
    seq,
    innings: 1,
    over: Math.floor((seq - 1) / 6),
    ballInOver: ((seq - 1) % 6) + 1,
    legal: true,
    runs: 1,
    extras: 0,
    extraType: null,
    wicket: false,
    batter: 'A. Batter',
    bowler: 'B. Bowler',
    commentary: null,
    scoreboard: {
      innings: 1,
      battingTeam: 'Red Lions',
      runs: seq,
      wickets: 0,
      overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      legalBalls,
      runRate: 6,
    },
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

export const MATCH: Match = {
  id: 'demo',
  title: 'Red Lions v Blue Sharks',
  teamA: 'Red Lions',
  teamB: 'Blue Sharks',
  oversPerInnings: 5,
  lastSeq: 0,
  scoreboard: null,
};

/** A stand-in for the browser WebSocket that tests drive by hand. */
export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static readonly CLOSED = 3;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  static get last(): FakeWebSocket {
    return FakeWebSocket.instances.at(-1)!;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  receive(message: unknown): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  /** Simulates the connection dropping. */
  drop(): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }

  close(): void {
    this.readyState = FakeWebSocket.CLOSED;
  }
}
