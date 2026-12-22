import { Redis } from 'ioredis';
import type { Ball } from '../balls.js';
import { LocalBus, type LiveBus } from './bus.js';
import { isBall, isLiveEvent, type LiveEvent } from './events.js';

const BALLS_CHANNEL = 'krikbuzz:balls';
const EVENTS_CHANNEL = 'krikbuzz:events';

/**
 * A bus shared by every instance through Redis pub/sub. Each instance publishes to Redis and
 * delivers only what it receives back, so local and remote subscribers see the same stream.
 * Pub/sub is fire and forget: a ball missed here is recovered by the hub's database catch-up.
 */
export class RedisBus implements LiveBus {
  private readonly local = new LocalBus();

  private constructor(
    private readonly publisher: Redis,
    private readonly subscriber: Redis,
  ) {
    subscriber.on('message', (channel: string, message: string) => {
      let payload: unknown;
      try {
        payload = JSON.parse(message);
      } catch {
        console.error(`Ignoring malformed message on ${channel}`);
        return;
      }
      if (channel === BALLS_CHANNEL) {
        if (isBall(payload)) void this.local.publish(payload);
        else console.error(`Ignoring message with an unexpected shape on ${channel}`);
      } else if (isLiveEvent(payload)) {
        void this.local.publishEvent(payload);
      } else {
        console.error(`Ignoring message with an unexpected shape on ${channel}`);
      }
    });
  }

  /** Connects and subscribes, so no message published after this resolves can be missed. */
  static async connect(url: string): Promise<RedisBus> {
    const publisher = new Redis(url);
    const subscriber = new Redis(url);
    for (const client of [publisher, subscriber]) {
      client.on('error', (err: Error) => console.error('Redis error:', err.message));
    }
    try {
      await subscriber.subscribe(BALLS_CHANNEL, EVENTS_CHANNEL);
    } catch (err) {
      publisher.disconnect();
      subscriber.disconnect();
      throw err;
    }
    return new RedisBus(publisher, subscriber);
  }

  async publish(ball: Ball): Promise<void> {
    await this.publisher.publish(BALLS_CHANNEL, JSON.stringify(ball));
  }

  subscribe(listener: (ball: Ball) => void): () => void {
    return this.local.subscribe(listener);
  }

  async publishEvent(event: LiveEvent): Promise<void> {
    await this.publisher.publish(EVENTS_CHANNEL, JSON.stringify(event));
  }

  subscribeEvents(listener: (event: LiveEvent) => void): () => void {
    return this.local.subscribeEvents(listener);
  }

  async close(): Promise<void> {
    await this.local.close();
    this.subscriber.disconnect();
    await this.publisher.quit().catch(() => this.publisher.disconnect());
  }
}
