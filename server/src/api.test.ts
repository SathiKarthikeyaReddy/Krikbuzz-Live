import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, createTestContext, type TestContext } from './testing/context.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(() => ctx.close());

const api = () => request(ctx.baseUrl);
const fan = { email: 'fan@test.local', password: 'fan-password-1', name: 'Fan One' };

describe('GET /api/health', () => {
  it('reports ok', async () => {
    const res = await api().get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('auth', () => {
  it('signs up a fan and returns a token and user without the hash', async () => {
    const res = await api().post('/api/auth/signup').send(fan);
    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toEqual({
      id: expect.any(String),
      email: fan.email,
      name: fan.name,
      role: 'fan',
    });
  });

  it('ignores a role sent in the signup body', async () => {
    const res = await api().post('/api/auth/signup').send({
      email: 'sneaky@test.local',
      password: 'sneaky-pass-1',
      name: 'Sneaky',
      role: 'admin',
    });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('fan');
  });

  it('rejects a duplicate email, case-insensitively', async () => {
    const res = await api()
      .post('/api/auth/signup')
      .send({ ...fan, email: 'FAN@test.local' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('email_taken');
  });

  it.each([
    [{ email: 'not-an-email', password: 'long-enough-1', name: 'X' }],
    [{ email: 'a@test.local', password: 'short', name: 'X' }],
    [{ email: 'a@test.local', password: 'long-enough-1', name: '  ' }],
    [{}],
  ])('rejects invalid signup input %j', async (body) => {
    const res = await api().post('/api/auth/signup').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_input');
  });

  it('logs in with the right password', async () => {
    const res = await api()
      .post('/api/auth/login')
      .send({ email: fan.email, password: fan.password });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.email).toBe(fan.email);
    expect(res.body.user).not.toHaveProperty('passwordHash');
  });

  it('gives the same 401 for a wrong password and an unknown email', async () => {
    const wrong = await api()
      .post('/api/auth/login')
      .send({ email: fan.email, password: 'nope-nope-1' });
    const unknown = await api()
      .post('/api/auth/login')
      .send({ email: 'who@test.local', password: 'nope-nope-1' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('logs the seeded admin in with the admin role', async () => {
    const res = await api().post('/api/auth/login').send(ADMIN);
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('admin');
  });

  it('returns JSON errors for malformed bodies', async () => {
    const res = await api()
      .post('/api/auth/login')
      .set('content-type', 'application/json')
      .send('{oops');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_json');
  });
});

describe('matches and balls', () => {
  it('lists the demo match with no scoreboard before the first ball', async () => {
    const res = await api().get('/api/matches');
    expect(res.status).toBe(200);
    expect(res.body.matches).toEqual([
      expect.objectContaining({ id: 'demo', lastSeq: 0, scoreboard: null, oversPerInnings: 5 }),
    ]);
  });

  it('returns balls after a seq, oldest first, and the scoreboard in the match list', async () => {
    const admin = await api().post('/api/auth/login').send(ADMIN);
    const sim = await api()
      .post('/api/matches/demo/simulate')
      .set('authorization', `Bearer ${admin.body.token}`)
      .send({ balls: 12 });
    expect(sim.status).toBe(201);
    expect(sim.body.balls).toHaveLength(12);

    const all = await api().get('/api/matches/demo/balls');
    expect(all.body.balls.map((b: { seq: number }) => b.seq)).toEqual(
      Array.from({ length: 12 }, (_, i) => i + 1),
    );
    const since = await api().get('/api/matches/demo/balls?since=9');
    expect(since.body.balls.map((b: { seq: number }) => b.seq)).toEqual([10, 11, 12]);
    const none = await api().get('/api/matches/demo/balls?since=12');
    expect(none.body).toEqual({ balls: [] });

    const matches = await api().get('/api/matches');
    const last = all.body.balls.at(-1);
    expect(matches.body.matches[0].lastSeq).toBe(12);
    expect(matches.body.matches[0].scoreboard).toEqual(last.scoreboard);
  });

  it('gives every ball the fields clients need', async () => {
    await ctx.settle();
    const res = await api().get('/api/matches/demo/balls?since=11');
    expect(res.body.balls[0]).toEqual({
      matchId: 'demo',
      seq: 12,
      innings: 1,
      over: expect.any(Number),
      ballInOver: expect.any(Number),
      legal: expect.any(Boolean),
      runs: expect.any(Number),
      extras: expect.any(Number),
      extraType: null,
      wicket: expect.any(Boolean),
      batter: expect.any(String),
      bowler: expect.any(String),
      commentary: expect.any(String),
      scoreboard: expect.objectContaining({ overs: expect.stringMatching(/^\d+\.[0-5]$/) }),
      createdAt: expect.any(String),
    });
  });

  it.each(['-1', 'abc', '1.5'])('rejects since=%s', async (since) => {
    const res = await api().get(`/api/matches/demo/balls?since=${since}`);
    expect(res.status).toBe(400);
  });

  it('returns 404 for an unknown match', async () => {
    expect((await api().get('/api/matches/nope/balls')).status).toBe(404);
  });
});

describe('POST /api/matches/:id/simulate', () => {
  it('returns 401 without a token or with a bad one', async () => {
    expect((await api().post('/api/matches/demo/simulate')).status).toBe(401);
    const bad = await api().post('/api/matches/demo/simulate').set('authorization', 'Bearer nope');
    expect(bad.status).toBe(401);
  });

  it('returns 403 for a fan', async () => {
    const login = await api()
      .post('/api/auth/login')
      .send({ email: fan.email, password: fan.password });
    const res = await api()
      .post('/api/matches/demo/simulate')
      .set('authorization', `Bearer ${login.body.token}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('lets the admin add one ball by default, and validates the count', async () => {
    const admin = await api().post('/api/auth/login').send(ADMIN);
    const auth = { authorization: `Bearer ${admin.body.token}` };
    const one = await api().post('/api/matches/demo/simulate').set(auth);
    expect(one.status).toBe(201);
    expect(one.body.balls).toHaveLength(1);
    const tooMany = await api().post('/api/matches/demo/simulate').set(auth).send({ balls: 1000 });
    expect(tooMany.status).toBe(400);
    const unknown = await api().post('/api/matches/nope/simulate').set(auth);
    expect(unknown.status).toBe(404);
  });
});

describe('unknown API routes', () => {
  it('return a JSON 404', async () => {
    const res = await api().get('/api/nothing-here');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
  });
});

describe('auth throttling', () => {
  it('answers 429 with Retry-After once a client address uses up its attempts', async () => {
    const own = await createTestContext();
    try {
      const attempt = () =>
        request(own.baseUrl).post('/api/auth/login').send({ email: fan.email, password: 'x' });
      for (let i = 0; i < 30; i++) expect((await attempt()).status).toBe(401);
      const blocked = await attempt();
      expect(blocked.status).toBe(429);
      expect(blocked.headers['retry-after']).toEqual(expect.any(String));
    } finally {
      await own.close();
    }
  });

  const attempt = (baseUrl: string, path: string, forwardedFor?: string) => {
    const req = request(baseUrl).post(path);
    return (forwardedFor ? req.set('X-Forwarded-For', forwardedFor) : req).send({
      email: fan.email,
      password: 'x',
    });
  };

  it('with one trusted proxy, ignores forged leading X-Forwarded-For entries', async () => {
    const own = await createTestContext(1, { trustProxy: 1 });
    try {
      for (let i = 0; i < 30; i++)
        expect((await attempt(own.baseUrl, '/api/auth/login', `10.0.0.${i}, 9.9.9.9`)).status).toBe(
          401,
        );
      expect((await attempt(own.baseUrl, '/api/auth/login', '10.0.1.1, 9.9.9.9')).status).toBe(429);
      // A different address added by the proxy is a different client.
      expect((await attempt(own.baseUrl, '/api/auth/login', '10.0.1.1, 8.8.8.8')).status).toBe(401);
    } finally {
      await own.close();
    }
  });

  it('with no trusted proxy, ignores X-Forwarded-For altogether', async () => {
    const own = await createTestContext(1, { trustProxy: 0 });
    try {
      for (let i = 0; i < 30; i++)
        expect((await attempt(own.baseUrl, '/api/auth/login', `10.0.0.${i}`)).status).toBe(401);
      expect((await attempt(own.baseUrl, '/api/auth/login', '8.8.8.8')).status).toBe(429);
    } finally {
      await own.close();
    }
  });

  it('counts signup and login attempts separately', async () => {
    const own = await createTestContext();
    try {
      for (let i = 0; i < 30; i++)
        expect((await attempt(own.baseUrl, '/api/auth/signup')).status).toBe(400);
      expect((await attempt(own.baseUrl, '/api/auth/signup')).status).toBe(429);
      expect((await attempt(own.baseUrl, '/api/auth/login')).status).toBe(401);
    } finally {
      await own.close();
    }
  });
});
