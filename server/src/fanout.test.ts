import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Simulator } from './simulator.js';
import { createTestContext, type TestContext } from './testing/context.js';

const run = promisify(execFile);
const script = fileURLToPath(new URL('../../scripts/fanout-test.mjs', import.meta.url));

let ctx: TestContext;
let simulator: Simulator;
beforeAll(async () => {
  ctx = await createTestContext(8);
  simulator = new Simulator(ctx.engine, 'demo', 100);
  simulator.start();
});
afterAll(async () => {
  simulator.stop();
  await ctx.close();
});

describe('scripts/fanout-test.mjs', () => {
  it('passes against a live server: 50 fans get every ball in time, and reconnects replay in order', async () => {
    const { stdout } = await run(
      process.execPath,
      [script, ctx.baseUrl, '--clients', '50', '--balls', '8'],
      { timeout: 60_000 },
    );
    expect(stdout).toContain('PASSED');
    expect(stdout).not.toContain('FAIL ');
  }, 70_000);

  it('exits non-zero when the server cannot be reached', async () => {
    await expect(run(process.execPath, [script, 'http://127.0.0.1:9'])).rejects.toMatchObject({
      code: 1,
    });
  });
});
