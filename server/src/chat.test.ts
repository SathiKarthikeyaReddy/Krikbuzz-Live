import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestContext, type TestContext } from './testing/context.js';
import { outage } from './testing/stubLlm.js';
import { signUpFan } from './testing/users.js';
import { connect } from './testing/ws.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(() => ctx.close());
beforeEach(() => {
  ctx.llm.requests.length = 0;
  ctx.llm.handler = () => '{"abusive": false}';
});

const post = (token: string | null, body: unknown, matchId = 'demo') => {
  const req = request(ctx.baseUrl).post(`/api/matches/${matchId}/chat`);
  return (token ? req.set('Authorization', `Bearer ${token}`) : req).send(body as object);
};
const history = async () =>
  (await request(ctx.baseUrl).get('/api/matches/demo/chat')).body.messages as Array<{
    text: string;
  }>;

describe('POST /api/matches/:id/chat', () => {
  it('needs a token', async () => {
    expect((await post(null, { text: 'hello' })).status).toBe(401);
  });

  it.each([[{ text: '   ' }], [{ text: 'x'.repeat(281) }], [{}], [{ text: 5 }]])(
    'rejects invalid input %j',
    async (body) => {
      const fan = await signUpFan(ctx.baseUrl);
      expect((await post(fan.token, body)).status).toBe(400);
    },
  );

  it('404s for an unknown match', async () => {
    const fan = await signUpFan(ctx.baseUrl);
    expect((await post(fan.token, { text: 'hi' }, 'nope')).status).toBe(404);
  });

  it('stores an allowed message, returns it, lists it in history and broadcasts it', async () => {
    const fan = await signUpFan(ctx.baseUrl, 'Meera');
    const client = await connect(`${ctx.wsUrl}/ws?matchId=demo&since=999`, ['chat']);
    const res = await post(fan.token, { text: '  What a shot!  ' });
    expect(res.status).toBe(201);
    expect(res.body.message).toEqual({
      id: expect.any(Number),
      matchId: 'demo',
      userId: fan.id,
      userName: 'Meera',
      text: 'What a shot!',
      createdAt: expect.any(String),
    });
    await client.waitFor(1);
    expect(client.messages[0]).toEqual({ type: 'chat', ...res.body.message });
    expect((await history()).map((m) => m.text)).toContain('What a shot!');
    client.ws.close();
  });

  it('rejects blocklisted abuse with 422 without asking the model, storing or broadcasting it', async () => {
    const fan = await signUpFan(ctx.baseUrl);
    const client = await connect(`${ctx.wsUrl}/ws?matchId=demo&since=999`, ['chat']);
    const res = await post(fan.token, { text: 'you absolute fucking donkey' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('message_rejected');
    expect(ctx.llm.requests).toHaveLength(0);
    expect((await history()).map((m) => m.text)).not.toContain('you absolute fucking donkey');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(client.messages).toHaveLength(0);
    client.ws.close();
  });

  it('rejects abuse the model flags with 422 and does not store it', async () => {
    const fan = await signUpFan(ctx.baseUrl);
    ctx.llm.handler = () => '{"abusive": true}';
    const res = await post(fan.token, { text: 'go back to where you came from' });
    expect(res.status).toBe(422);
    expect((await history()).map((m) => m.text)).not.toContain('go back to where you came from');
  });

  it('fails closed with 503 when the model is down, and stores nothing', async () => {
    const fan = await signUpFan(ctx.baseUrl);
    ctx.llm.handler = outage;
    const before = (await history()).length;
    const down = await post(fan.token, { text: 'hello again' });
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('moderation_unavailable');
    expect(await history()).toHaveLength(before);
  });

  it('answers the sixth message within 10 seconds with 429 and Retry-After', async () => {
    const fan = await signUpFan(ctx.baseUrl);
    for (let i = 1; i <= 5; i++) {
      expect((await post(fan.token, { text: `message ${i}` })).status).toBe(201);
    }
    const calls = ctx.llm.requests.length;
    const res = await post(fan.token, { text: 'message 6' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('rate_limited');
    expect(Number(res.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(10);
    expect(ctx.llm.requests).toHaveLength(calls);
    expect((await history()).map((m) => m.text)).not.toContain('message 6');
  });

  it('limits each fan separately', async () => {
    const [a, b] = [await signUpFan(ctx.baseUrl), await signUpFan(ctx.baseUrl)];
    for (let i = 0; i < 5; i++) await post(a.token, { text: `a${i}` });
    expect((await post(a.token, { text: 'a5' })).status).toBe(429);
    expect((await post(b.token, { text: 'b0' })).status).toBe(201);
  });
});

describe('GET /api/matches/:id/chat', () => {
  it('returns at most the latest 50 messages, oldest first', async () => {
    const fans = await Promise.all(Array.from({ length: 12 }, () => signUpFan(ctx.baseUrl)));
    for (const [i, fan] of fans.entries()) {
      for (let j = 0; j < 5; j++) await post(fan.token, { text: `bulk ${i}-${j}` });
    }
    const messages = await history();
    expect(messages).toHaveLength(50);
    expect(messages.at(-1)!.text).toBe('bulk 11-4');
  });

  it('404s for an unknown match', async () => {
    expect((await request(ctx.baseUrl).get('/api/matches/nope/chat')).status).toBe(404);
  });
});
