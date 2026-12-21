import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext, type TestContext } from '../testing/context.js';
import { outage } from '../testing/stubLlm.js';
import { connect } from '../testing/ws.js';
import type { InningsFacts } from './facts.js';
import { templateSummary, type InningsSummary } from './summary.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext(8);
});
afterAll(() => ctx.close());
beforeEach(() => {
  ctx.llm.requests.length = 0;
  ctx.llm.handler = outage;
});

const summaries = async () =>
  (await request(ctx.baseUrl).get('/api/matches/demo/summaries')).body
    .summaries as InningsSummary[];

describe('innings summary', () => {
  it('is written once an innings ends, with exactly 3 highlights, stored, pushed and listed', async () => {
    ctx.llm.handler = (r) => {
      const facts = JSON.parse(r.prompt) as InningsFacts;
      return JSON.stringify({
        summary: `${facts.battingTeam} made ${facts.runs}/${facts.wickets}.`,
        highlights: [
          `${facts.batters[0]!.name} top scored with ${facts.batters[0]!.runs}.`,
          `${facts.fours} fours were hit.`,
          `${facts.sixes} sixes were hit.`,
        ],
      });
    };
    const client = await connect(`${ctx.wsUrl}/ws?matchId=demo&since=999`, ['summary']);
    await ctx.engine.deliver('demo', 25);
    await ctx.settle();
    expect(await summaries()).toEqual([]); // innings 1 has 30 legal balls, so it is still going

    const balls = await ctx.engine.deliver('demo', 20);
    await ctx.settle();
    const [first] = await summaries();
    const last = balls.filter((b) => b.innings === 1).at(-1)!;
    expect(first).toMatchObject({
      matchId: 'demo',
      innings: 1,
      summary: `${last.scoreboard.battingTeam} made ${last.scoreboard.runs}/${last.scoreboard.wickets}.`,
    });
    expect(first!.highlights).toHaveLength(3);

    await client.waitFor(1);
    expect(client.messages[0]).toEqual({ type: 'summary', ...first });
    client.ws.close();
  });

  it('is written once per innings', async () => {
    const before = (await summaries()).length;
    await ctx.engine.deliver('demo', 5);
    await ctx.settle();
    expect(await summaries()).toHaveLength(before);
  });

  it.each([
    ['an ungrounded number', { summary: 'They scored 999.', highlights: ['a', 'b', 'c'] }],
    ['two highlights', { summary: 'Fine.', highlights: ['a', 'b'] }],
    ['four highlights', { summary: 'Fine.', highlights: ['a', 'b', 'c', 'd'] }],
    ['a blank highlight', { summary: 'Fine.', highlights: ['a', ' ', 'c'] }],
  ])('uses the template when the model sends %s', async (_label, reply) => {
    ctx.llm.handler = () => JSON.stringify(reply);
    await finishInnings();
    const latest = (await summaries()).at(-1)!;
    expect(latest.highlights).toHaveLength(3);
    expect(latest.summary).toMatch(
      / finished on \d+\/\d+ after \d+\.\d overs at [\d.]+ runs per over\.$/,
    );
  });

  it('uses the template when the model is down', async () => {
    await finishInnings();
    const latest = (await summaries()).at(-1)!;
    expect(latest.highlights).toHaveLength(3);
    expect(latest.highlights[0]).toMatch(/top scored with \d+ off \d+ balls\.$/);
  });
});

/** Plays on until a new summary appears. */
async function finishInnings(): Promise<void> {
  const before = (await summaries()).length;
  for (let i = 0; i < 80 && (await summaries()).length === before; i++) {
    await ctx.engine.deliver('demo', 1);
    await ctx.settle();
  }
}

describe('templateSummary', () => {
  const facts: InningsFacts = {
    innings: 1,
    battingTeam: 'Mumbai Mavericks',
    status: 'completed',
    runs: 52,
    wickets: 3,
    overs: '5.0',
    runRate: 10.4,
    extras: 4,
    fours: 5,
    sixes: 2,
    batters: [{ name: 'R. Verma', runs: 23, balls: 14, fours: 2, sixes: 1 }],
    bowlers: [{ name: 'I. Sethi', wickets: 2, runsConceded: 18, overs: '2.0' }],
  };

  it('builds three highlights from the facts', () => {
    expect(templateSummary(facts)).toEqual({
      summary: 'Mumbai Mavericks finished on 52/3 after 5.0 overs at 10.4 runs per over.',
      highlights: [
        'R. Verma top scored with 23 off 14 balls.',
        'I. Sethi took 2 wickets for 18 runs.',
        'The innings had 5 fours, 2 sixes and 4 extras.',
      ],
    });
  });

  it('still gives three highlights when nobody batted or bowled', () => {
    const result = templateSummary({ ...facts, batters: [], bowlers: [] });
    expect(result.highlights).toHaveLength(3);
  });
});
