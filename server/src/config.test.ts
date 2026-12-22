import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { LimitedLlm } from './llm/limited.js';

const env = {
  DATABASE_URL: 'postgresql://u:p@localhost/db',
  GROQ_API_KEY: 'key',
  JWT_SECRET: 'a-secret-of-sixteen-chars',
};

describe('loadConfig defaults', () => {
  it('plays a ball every 3 s with 24 background model calls a minute', () => {
    const config = loadConfig(env);
    expect(config.simIntervalMs).toBe(3000);
    expect(config.llmBackgroundPerMinute).toBe(24);
    expect(config.llmInteractivePerMinute).toBe(10);
  });

  it('trusts one proxy hop by default and accepts 0', () => {
    expect(loadConfig(env).trustProxy).toBe(1);
    expect(loadConfig({ ...env, TRUST_PROXY: '0' }).trustProxy).toBe(0);
    expect(() => loadConfig({ ...env, TRUST_PROXY: '-1' })).toThrow('TRUST_PROXY');
  });

  it('gives every simulated ball a model line within the default budget', async () => {
    const { simIntervalMs, llmBackgroundPerMinute } = loadConfig(env);
    let now = 0;
    const llm = new LimitedLlm(
      { generate: async () => 'line' },
      llmBackgroundPerMinute,
      2,
      () => now,
    );
    const ballsPerMinute = 60_000 / simIntervalMs;
    // Three minutes of balls, one call per ball, plus the 4 calls a minute kept for summaries.
    for (let i = 0; i < ballsPerMinute * 3; i++) {
      now += simIntervalMs;
      await expect(llm.generate({ system: 's', prompt: 'p' })).resolves.toBe('line');
    }
    expect(ballsPerMinute).toBeLessThanOrEqual(llmBackgroundPerMinute);
  });
});

describe('loadConfig push keys', () => {
  const vapid = {
    VAPID_PUBLIC_KEY: 'public',
    VAPID_PRIVATE_KEY: 'private',
    VAPID_SUBJECT: 'mailto:ops@example.com',
  };

  it('disables push without keys and enables it with all three', () => {
    expect(loadConfig(env).vapid).toBeUndefined();
    expect(loadConfig({ ...env, ...vapid }).vapid).toEqual({
      publicKey: 'public',
      privateKey: 'private',
      subject: 'mailto:ops@example.com',
    });
  });

  it('rejects a partial set of keys and a subject that is not mailto: or https', () => {
    expect(() => loadConfig({ ...env, VAPID_PUBLIC_KEY: 'public' })).toThrow('VAPID');
    expect(() => loadConfig({ ...env, ...vapid, VAPID_SUBJECT: 'ops@example.com' })).toThrow(
      'VAPID_SUBJECT',
    );
  });
});
