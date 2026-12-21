import type { Ball } from '../balls.js';
import type { LiveEvent } from './events.js';

/**
 * Carries everything a match room shows from the process that produced it to every hub:
 * stored balls (which are replayed by seq) and live events (which are not).
 * The local implementation is in-process; a Redis implementation can replace it
 * to fan out across instances without changing the hub or the producers.
 */
export interface LiveBus {
  publish(ball: Ball): Promise<void>;
  subscribe(listener: (ball: Ball) => void): void;
  publishEvent(event: LiveEvent): Promise<void>;
  subscribeEvents(listener: (event: LiveEvent) => void): void;
  close(): Promise<void>;
}

export class LocalBus implements LiveBus {
  private readonly ballListeners: Array<(ball: Ball) => void> = [];
  private readonly eventListeners: Array<(event: LiveEvent) => void> = [];

  publish(ball: Ball): Promise<void> {
    for (const listener of this.ballListeners) listener(ball);
    return Promise.resolve();
  }

  subscribe(listener: (ball: Ball) => void): void {
    this.ballListeners.push(listener);
  }

  publishEvent(event: LiveEvent): Promise<void> {
    for (const listener of this.eventListeners) listener(event);
    return Promise.resolve();
  }

  subscribeEvents(listener: (event: LiveEvent) => void): void {
    this.eventListeners.push(listener);
  }

  close(): Promise<void> {
    this.ballListeners.length = 0;
    this.eventListeners.length = 0;
    return Promise.resolve();
  }
}
