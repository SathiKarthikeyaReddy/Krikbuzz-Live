import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isPushServiceUrl } from './routes/push.js';
import { createTestContext, type TestContext } from './testing/context.js';

const vapid = { publicKey: 'test-public-key', privateKey: 'private', subject: 'mailto:a@b.co' };
const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/endpoint-1',
  keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
};

describe('push routes with keys configured', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestContext(1, { vapid });
  });
  afterAll(() => ctx.close());
  const api = () => request(ctx.baseUrl);
  const stored = async () =>
    (
      await ctx.db.query<{ endpoint: string; match_id: string; auth: string }>(
        'SELECT endpoint, match_id, auth FROM push_subscriptions',
      )
    ).rows;

  it('returns the public key', async () => {
    const res = await api().get('/api/push/key');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ publicKey: 'test-public-key' });
  });

  it('stores a subscription for the demo match and upserts by endpoint', async () => {
    expect((await api().post('/api/push/subscribe').send(subscription)).status).toBe(201);
    const again = { ...subscription, keys: { p256dh: 'p256dh-key', auth: 'new-auth' } };
    expect((await api().post('/api/push/subscribe').send(again)).status).toBe(201);
    expect(await stored()).toEqual([
      { endpoint: subscription.endpoint, match_id: 'demo', auth: 'new-auth' },
    ]);
  });

  it('rejects bad input and unknown matches', async () => {
    const bad = [
      { ...subscription, endpoint: 'http://push.test/insecure' },
      { ...subscription, endpoint: 'not a url' },
      { ...subscription, endpoint: 'https://169.254.169.254/latest/meta-data' },
      { endpoint: subscription.endpoint },
      { ...subscription, keys: { p256dh: '', auth: 'a' } },
    ];
    for (const body of bad) {
      expect((await api().post('/api/push/subscribe').send(body)).status).toBe(400);
    }
    const unknown = await api()
      .post('/api/push/subscribe')
      .send({ ...subscription, matchId: 'nope' });
    expect(unknown.status).toBe(404);
  });

  it('deletes a subscription, and deleting twice is fine', async () => {
    const del = () => api().delete('/api/push/subscribe').send({ endpoint: subscription.endpoint });
    expect((await del()).status).toBe(204);
    expect((await del()).status).toBe(204);
    expect(await stored()).toEqual([]);
    expect((await api().delete('/api/push/subscribe').send({})).status).toBe(400);
  });

  it('limits requests per address', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 25; i++) {
      codes.push((await api().delete('/api/push/subscribe').send({ endpoint: 'x' })).status);
    }
    expect(codes).toContain(429);
  });
});

describe('push routes without keys', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestContext();
  });
  afterAll(() => ctx.close());

  it('answers 404 everywhere', async () => {
    const api = request(ctx.baseUrl);
    expect((await api.get('/api/push/key')).status).toBe(404);
    expect((await api.post('/api/push/subscribe').send(subscription)).status).toBe(404);
    expect((await api.delete('/api/push/subscribe').send({ endpoint: 'x' })).status).toBe(404);
  });
});

describe('isPushServiceUrl', () => {
  it('accepts the push services of the major browsers', () => {
    for (const url of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ])
      expect(isPushServiceUrl(url), url).toBe(true);
  });

  it('rejects internal, look-alike, non-default-port and credentialed addresses', () => {
    for (const url of [
      'https://169.254.169.254/latest/meta-data',
      'https://localhost/x',
      'https://fcm.googleapis.com.evil.test/x',
      'https://evilfcm.googleapis.com.test/x',
      'https://evil.test/?h=fcm.googleapis.com',
      'https://fcm.googleapis.com:8443/x',
      'https://user:pw@fcm.googleapis.com/x',
      'http://fcm.googleapis.com/x',
      'not a url',
    ])
      expect(isPushServiceUrl(url), url).toBe(false);
  });
});
