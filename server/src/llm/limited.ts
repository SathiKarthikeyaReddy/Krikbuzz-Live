import { SlidingWindowLimiter } from '../ratelimit.js';
import { LlmError, type Llm, type LlmRequest } from './types.js';

const WINDOW_MS = 60_000;

/**
 * Keeps one use of the model inside the free-tier quota: at most `perMinute` calls per minute
 * and `maxConcurrent` in flight. Over the limit it fails at once instead of queueing, so callers
 * fall back immediately and a backlog can never build up behind a slow model.
 */
export class LimitedLlm implements Llm {
  private readonly window: SlidingWindowLimiter;
  private inFlight = 0;

  constructor(
    private readonly inner: Llm,
    perMinute: number,
    private readonly maxConcurrent: number,
    now: () => number = Date.now,
  ) {
    this.window = new SlidingWindowLimiter(perMinute, WINDOW_MS, now);
  }

  async generate(request: LlmRequest): Promise<string> {
    if (this.inFlight >= this.maxConcurrent) throw new LlmError('Too many model calls in flight');
    if (!this.window.take('llm').allowed) throw new LlmError('Model call budget used up');
    this.inFlight++;
    try {
      return await this.inner.generate(request);
    } finally {
      this.inFlight--;
    }
  }
}
