import type { Ball } from '../balls.js';

/**
 * Carries stored balls from the process that created them to every hub.
 * The local implementation is in-process; a Redis implementation can replace it
 * to fan out across instances without changing the hub or the engine.
 */
export interface BallBus {
  publish(ball: Ball): Promise<void>;
  subscribe(listener: (ball: Ball) => void): void;
  close(): Promise<void>;
}

export class LocalBus implements BallBus {
  private readonly listeners: Array<(ball: Ball) => void> = [];

  publish(ball: Ball): Promise<void> {
    for (const listener of this.listeners) listener(ball);
    return Promise.resolve();
  }

  subscribe(listener: (ball: Ball) => void): void {
    this.listeners.push(listener);
  }

  close(): Promise<void> {
    this.listeners.length = 0;
    return Promise.resolve();
  }
}
