import { describe, expect, it } from 'vitest';
import { LimitedLlm } from './limited.js';
import { LlmError, type Llm } from './types.js';

const request = { system: 's', prompt: 'p' };

describe('LimitedLlm', () => {
  it('refuses calls beyond the per-minute budget and recovers as the window moves', async () => {
    let now = 0;
    const llm = new LimitedLlm({ generate: async () => 'ok' }, 2, 5, () => now);
    await llm.generate(request);
    await llm.generate(request);
    await expect(llm.generate(request)).rejects.toThrow(LlmError);
    now = 60_001;
    await expect(llm.generate(request)).resolves.toBe('ok');
  });

  it('refuses calls beyond the concurrency cap instead of queueing them', async () => {
    let release: () => void = () => {};
    const slow: Llm = {
      generate: () => new Promise((resolve) => (release = () => resolve('done'))),
    };
    const llm = new LimitedLlm(slow, 100, 1);
    const first = llm.generate(request);
    await expect(llm.generate(request)).rejects.toThrow('in flight');
    release();
    await expect(first).resolves.toBe('done');
    const second = llm.generate(request);
    release();
    await expect(second).resolves.toBe('done');
  });

  it('frees its slot when the model fails', async () => {
    const llm = new LimitedLlm(
      {
        generate: () => Promise.reject(new LlmError('down')),
      },
      100,
      1,
    );
    await expect(llm.generate(request)).rejects.toThrow('down');
    await expect(llm.generate(request)).rejects.toThrow('down');
  });
});
