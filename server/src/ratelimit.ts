import type { Request, RequestHandler } from 'express';
import { HttpError } from './errors.js';

export interface LimitResult {
  allowed: boolean;
  /** When not allowed: milliseconds until a slot frees up. */
  retryAfterMs: number;
}

const SWEEP_THRESHOLD = 10_000;

/** Allows `limit` hits per `windowMs` for each key, counting only allowed hits. */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  take(key: string): LimitResult {
    const now = this.now();
    if (this.hits.size > SWEEP_THRESHOLD) this.sweep(now);
    const recent = (this.hits.get(key) ?? []).filter((t) => t > now - this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return { allowed: false, retryAfterMs: recent[0]! + this.windowMs - now };
    }
    recent.push(now);
    this.hits.set(key, recent);
    return { allowed: true, retryAfterMs: 0 };
  }

  private sweep(now: number): void {
    for (const [key, times] of this.hits) {
      if (times.every((t) => t <= now - this.windowMs)) this.hits.delete(key);
    }
  }
}

/** Express middleware limiting each signed-in user. Must run after requireAuth. */
export function rateLimitPerUser(limiter: SlidingWindowLimiter, message: string): RequestHandler {
  return rateLimitBy(limiter, message, (req) => req.user!.id);
}

/** Limits each signed-in user, or each client address when the request is anonymous. */
export function rateLimitPerUserOrIp(
  limiter: SlidingWindowLimiter,
  message: string,
): RequestHandler {
  return rateLimitBy(limiter, message, (req) => req.user?.id ?? req.ip ?? 'unknown');
}

function rateLimitBy(
  limiter: SlidingWindowLimiter,
  message: string,
  keyOf: (req: Request) => string,
): RequestHandler {
  return (req, res, next) => {
    const result = limiter.take(keyOf(req));
    if (!result.allowed) {
      res.set('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)));
      throw new HttpError(429, 'rate_limited', message);
    }
    next();
  };
}
