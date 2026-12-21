import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { getMatch, listBallsAfter, type Ball } from '../balls.js';
import type { Db } from '../db.js';
import type { LiveBus } from './bus.js';
import type { LiveEvent } from './events.js';
import { REPLAY_PAGE_SIZE, Subscriber, type Frame } from './subscriber.js';

const HEARTBEAT_MS = 30_000;
const MAX_BUFFERED_BYTES = 1_000_000;
const POLICY_VIOLATION = 1008;
const INTERNAL_ERROR = 1011;

const querySchema = z.object({
  matchId: z.string().min(1).max(64),
  since: z.coerce.number().int().min(0).default(0),
});

export function toFrame(ball: Ball): Frame {
  return { seq: ball.seq, payload: JSON.stringify({ type: 'ball', ...ball }) };
}

/** Per-match rooms of WebSocket fans. Every ball published on the bus is fanned out to its room. */
export class Hub {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly rooms = new Map<string, Set<Subscriber>>();
  private readonly liveness = new WeakMap<WebSocket, { value: boolean }>();
  private heartbeat?: NodeJS.Timeout;

  constructor(
    private readonly db: Db,
    bus: LiveBus,
  ) {
    bus.subscribe((ball) => this.fanOut(ball));
    bus.subscribeEvents((event) => this.fanOutEvent(event));
  }

  attach(server: Server): void {
    server.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.handleConnection(ws, url.searchParams).catch((err) => {
          console.error('WebSocket setup failed:', err);
          ws.close(INTERNAL_ERROR, 'internal error');
        });
      });
    });
    this.heartbeat = setInterval(() => this.pingAll(), HEARTBEAT_MS);
    this.heartbeat.unref();
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeat);
    for (const ws of this.wss.clients) ws.terminate();
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }

  private async handleConnection(ws: WebSocket, params: URLSearchParams): Promise<void> {
    const query = querySchema.safeParse({
      matchId: params.get('matchId') ?? undefined,
      since: params.get('since') ?? undefined,
    });
    if (!query.success) {
      ws.close(POLICY_VIOLATION, 'matchId and a non-negative integer since are required');
      return;
    }
    const { matchId, since } = query.data;
    if (!(await getMatch(this.db, matchId))) {
      ws.close(POLICY_VIOLATION, 'unknown match');
      return;
    }
    if (ws.readyState !== WebSocket.OPEN) return;

    const onError = (err: unknown) => {
      console.error('WebSocket catch-up failed:', err);
      ws.close(INTERNAL_ERROR, 'internal error');
    };
    const subscriber = new Subscriber(since, {
      send: (payload) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
          ws.terminate(); // too slow to follow: it reconnects with its last seq and replays
          return;
        }
        ws.send(payload);
      },
      fetchAfter: async (seq) =>
        (await listBallsAfter(this.db, matchId, seq, REPLAY_PAGE_SIZE)).map(toFrame),
      onError,
    });

    // Join the room before replaying so live balls are buffered rather than missed.
    const room = this.rooms.get(matchId) ?? new Set<Subscriber>();
    room.add(subscriber);
    this.rooms.set(matchId, room);
    ws.on('close', () => {
      room.delete(subscriber);
      if (room.size === 0 && this.rooms.get(matchId) === room) this.rooms.delete(matchId);
    });
    ws.on('error', () => ws.terminate());

    const alive = { value: true };
    ws.on('pong', () => (alive.value = true));
    this.liveness.set(ws, alive);

    await subscriber.start().catch(onError);
  }

  private pingAll(): void {
    for (const ws of this.wss.clients) {
      const alive = this.liveness.get(ws);
      if (alive && !alive.value) {
        ws.terminate();
        continue;
      }
      if (alive) alive.value = false;
      ws.ping();
    }
  }

  private fanOut(ball: Ball): void {
    const room = this.rooms.get(ball.matchId);
    if (!room) return;
    const frame = toFrame(ball);
    for (const subscriber of room) subscriber.onLive(frame);
  }

  private fanOutEvent(event: LiveEvent): void {
    const room = this.rooms.get(event.matchId);
    if (!room) return;
    const payload = JSON.stringify(event);
    for (const subscriber of room) subscriber.onEvent(payload);
  }
}
