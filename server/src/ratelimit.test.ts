import { describe, expect, it } from 'vitest';
import { SlidingWindowLimiter } from './ratelimit.js';

describe('SlidingWindowLimiter', () => {
  it('allows the limit, then refuses until the oldest hit leaves the window', () => {
    let now = 1000;
    const limiter = new SlidingWindowLimiter(2, 10_000, () => now);
    expect(limiter.take('a').allowed).toBe(true);
    now += 3000;
    expect(limiter.take('a').allowed).toBe(true);
    now += 1000;
    expect(limiter.take('a')).toEqual({ allowed: false, retryAfterMs: 6000 });
    now += 6000;
    expect(limiter.take('a').allowed).toBe(true);
  });

  it('counts each key separately', () => {
    const limiter = new SlidingWindowLimiter(1, 10_000, () => 0);
    expect(limiter.take('a').allowed).toBe(true);
    expect(limiter.take('b').allowed).toBe(true);
    expect(limiter.take('a').allowed).toBe(false);
  });

  it('does not extend the block when refused hits keep arriving', () => {
    let now = 0;
    const limiter = new SlidingWindowLimiter(1, 1000, () => now);
    limiter.take('a');
    for (now = 100; now < 1000; now += 100) expect(limiter.take('a').allowed).toBe(false);
    now = 1000;
    expect(limiter.take('a').allowed).toBe(true);
  });
});
