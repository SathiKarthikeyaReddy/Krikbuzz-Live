import { sendNotification } from 'web-push';
import { templateCommentary } from '../ai/commentary.js';
import type { Ball } from '../balls.js';
import type { VapidConfig } from '../config.js';
import type { Db } from '../db.js';
import type { LiveBus } from '../realtime/bus.js';
import { TaskTracker } from '../tasks.js';

const MAX_CONCURRENT_SENDS = 20;
/** A wicket alert is worthless after a few minutes, so push services should drop it then. */
const TTL_SECONDS = 300;

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Delivers one payload. Rejects with a `statusCode` when the push service refuses it. */
export type PushSender = (target: PushTarget, payload: string) => Promise<void>;

export function webPushSender(vapid: VapidConfig): PushSender {
  return async (target, payload) => {
    await sendNotification(target, payload, { TTL: TTL_SECONDS, vapidDetails: vapid });
  };
}

function statusOf(err: unknown): number | undefined {
  return typeof err === 'object' && err !== null && 'statusCode' in err
    ? Number((err as { statusCode: unknown }).statusCode)
    : undefined;
}

/**
 * Sends a Web Push alert to every subscriber of a match when a wicket falls. It runs in the
 * background after the ball is stored and broadcast, so a slow push service never delays the feed.
 */
export class PushService {
  private readonly tasks = new TaskTracker();
  private readonly unsubscribe: () => void;

  constructor(
    private readonly db: Db,
    bus: LiveBus,
    private readonly send: PushSender,
  ) {
    this.unsubscribe = bus.subscribe((ball) => {
      if (ball.wicket) this.tasks.run('Push', () => this.notify(ball));
    });
  }

  idle(): Promise<void> {
    return this.tasks.idle();
  }

  /** Stops listening for balls and waits for sends already started. */
  async stop(): Promise<void> {
    this.unsubscribe();
    await this.tasks.idle();
  }

  private async notify(ball: Ball): Promise<void> {
    const { rows } = await this.db.query<{ endpoint: string; p256dh: string; auth: string }>(
      'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE match_id = $1',
      [ball.matchId],
    );
    const payload = JSON.stringify({
      title: `Wicket! ${ball.scoreboard.battingTeam} ${ball.scoreboard.runs}/${ball.scoreboard.wickets}`,
      body: templateCommentary(ball),
      matchId: ball.matchId,
    });
    let next = 0;
    const worker = async () => {
      while (next < rows.length) {
        const row = rows[next++]!;
        await this.deliver(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payload,
        );
      }
    };
    await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT_SENDS, rows.length) }, worker));
  }

  private async deliver(target: PushTarget, payload: string): Promise<void> {
    try {
      await this.send(target, payload);
    } catch (err) {
      const status = statusOf(err);
      if (status === 404 || status === 410) {
        await this.db.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [
          target.endpoint,
        ]);
      } else {
        // Only the status is logged: the error text can echo the endpoint or keys.
        console.error(`Push delivery failed (status ${status ?? 'unknown'})`);
      }
    }
  }
}
