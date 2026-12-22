import type { Ball } from '../balls.js';
import type { LiveEvent } from './events.js';

/**
 * Carries everything a match room shows from the process that produced it to every hub:
 * stored balls (which are replayed by seq) and live events (which are not).
 * `LocalBus` keeps it in one process; `RedisBus` shares it between instances.
 * Subscribing returns a function that removes the listener again.
 */
export interface LiveBus {
  publish(ball: Ball): Promise<void>;
  subscribe(listener: (ball: Ball) => void): () => void;
  publishEvent(event: LiveEvent): Promise<void>;
  subscribeEvents(listener: (event: LiveEvent) => void): () => void;
  close(): Promise<void>;
}

export class LocalBus implements LiveBus {
  private readonly ballListeners = new Set<(ball: Ball) => void>();
  private readonly eventListeners = new Set<(event: LiveEvent) => void>();

  publish(ball: Ball): Promise<void> {
    for (const listener of this.ballListeners) listener(ball);
    return Promise.resolve();
  }

  subscribe(listener: (ball: Ball) => void): () => void {
    this.ballListeners.add(listener);
    return () => this.ballListeners.delete(listener);
  }

  publishEvent(event: LiveEvent): Promise<void> {
    for (const listener of this.eventListeners) listener(event);
    return Promise.resolve();
  }

  subscribeEvents(listener: (event: LiveEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  close(): Promise<void> {
    this.ballListeners.clear();
    this.eventListeners.clear();
    return Promise.resolve();
  }
}
