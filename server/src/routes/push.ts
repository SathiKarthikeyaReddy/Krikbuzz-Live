import { Router } from 'express';
import { z } from 'zod';
import { requireMatch } from '../balls.js';
import type { Db } from '../db.js';
import { HttpError, parseInput } from '../errors.js';
import { rateLimitPerUserOrIp, SlidingWindowLimiter } from '../ratelimit.js';

const PUSH_LIMIT = 20;
const PUSH_WINDOW_MS = 60_000;
const DEMO_MATCH_ID = 'demo';

/**
 * Hosts of the push services that browsers use. The server POSTs to a subscription's endpoint, so
 * accepting any https URL would let an anonymous caller aim those requests at internal services.
 */
const PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com', // Chrome, Edge, Opera, Brave
  'push.services.mozilla.com', // Firefox
  'push.apple.com', // Safari
  'notify.windows.com', // legacy Edge
];

export function isPushServiceUrl(value: string): boolean {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.port !== '' || url.username || url.password)
    return false;
  return PUSH_HOST_SUFFIXES.some((s) => url.hostname === s || url.hostname.endsWith(`.${s}`));
}

const subscribeSchema = z.object({
  endpoint: z
    .url({ protocol: /^https$/ })
    .max(2048)
    .refine(isPushServiceUrl, 'must be a browser push service address'),
  keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(256) }),
  matchId: z.string().min(1).max(64).default(DEMO_MATCH_ID),
});

const unsubscribeSchema = z.object({ endpoint: z.string().min(1).max(2048) });

/** Web Push subscriptions. Every endpoint answers 404 when no VAPID keys are configured. */
export function pushRoutes(db: Db, publicKey: string | undefined): Router {
  const router = Router();
  const limit = rateLimitPerUserOrIp(
    new SlidingWindowLimiter(PUSH_LIMIT, PUSH_WINDOW_MS),
    'Too many push requests, try again shortly',
  );

  router.use((_req, _res, next) => {
    if (!publicKey) throw new HttpError(404, 'push_disabled', 'Push notifications are not enabled');
    next();
  });

  router.get('/key', (_req, res) => {
    res.json({ publicKey });
  });

  router.post('/subscribe', limit, async (req, res) => {
    const { endpoint, keys, matchId } = parseInput(subscribeSchema, req.body);
    await requireMatch(db, matchId);
    await db.query(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, match_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (endpoint) DO UPDATE
         SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, match_id = EXCLUDED.match_id`,
      [endpoint, keys.p256dh, keys.auth, matchId],
    );
    res.status(201).json({ ok: true });
  });

  router.delete('/subscribe', limit, async (req, res) => {
    const { endpoint } = parseInput(unsubscribeSchema, req.body);
    await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
    res.status(204).end();
  });

  return router;
}
