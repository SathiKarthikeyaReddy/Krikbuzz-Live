import type { MatchEngine } from './engine.js';

/** Drives a match forever: one delivery every `intervalMs`. A failed delivery is logged and retried. */
export class Simulator {
  private timer?: NodeJS.Timeout;
  private stopped = true;

  constructor(
    private readonly engine: MatchEngine,
    private readonly matchId: string,
    private readonly intervalMs: number,
  ) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.schedule();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private schedule(): void {
    this.timer = setTimeout(() => {
      this.engine
        .deliver(this.matchId)
        .catch((err: unknown) => console.error('Simulator delivery failed:', err))
        .finally(() => {
          if (!this.stopped) this.schedule();
        });
    }, this.intervalMs);
  }
}
