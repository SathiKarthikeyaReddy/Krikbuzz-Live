import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { signToken } from '../auth/tokens.js';
import { createUser, findUserWithHash } from '../auth/users.js';
import type { Db } from '../db.js';
import { HttpError, parseInput } from '../errors.js';
import { SlidingWindowLimiter } from '../ratelimit.js';

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

const signupSchema = z.object({
  email,
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(50),
});

const loginSchema = z.object({ email, password: z.string().min(1).max(128) });

const UNIQUE_VIOLATION = '23505';
const AUTH_LIMIT = 30;
const AUTH_WINDOW_MS = 60_000;

/** Hashed for unknown emails so a login takes about as long whether or not the account exists. */
const DUMMY_HASH = `${'00'.repeat(16)}:${'00'.repeat(64)}`;

/** Every attempt runs scrypt, so each client address gets a small budget per endpoint. */
function limitByIp(): RequestHandler {
  const limiter = new SlidingWindowLimiter(AUTH_LIMIT, AUTH_WINDOW_MS);
  return (req, res, next) => {
    const result = limiter.take(req.ip ?? 'unknown');
    if (!result.allowed) {
      res.set('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)));
      throw new HttpError(429, 'rate_limited', 'Too many attempts, try again shortly');
    }
    next();
  };
}

export function authRoutes(db: Db, jwtSecret: string): Router {
  const router = Router();
  router.post('/signup', limitByIp(), async (req, res) => {
    const input = parseInput(signupSchema, req.body);
    // Role is never read from the request: signup always creates a fan.
    const user = await createUser(db, {
      email: input.email,
      name: input.name,
      passwordHash: await hashPassword(input.password),
    }).catch((err: unknown) => {
      if ((err as { code?: string }).code === UNIQUE_VIOLATION) {
        throw new HttpError(409, 'email_taken', 'An account with this email already exists');
      }
      throw err;
    });
    res.status(201).json({ token: signToken(user.id, jwtSecret), user });
  });

  router.post('/login', limitByIp(), async (req, res) => {
    const input = parseInput(loginSchema, req.body);
    const found = await findUserWithHash(db, input.email);
    const valid = await verifyPassword(input.password, found?.passwordHash ?? DUMMY_HASH);
    if (!found || !valid)
      throw new HttpError(401, 'invalid_credentials', 'Wrong email or password');
    const user = { id: found.id, email: found.email, name: found.name, role: found.role };
    res.json({ token: signToken(user.id, jwtSecret), user });
  });

  return router;
}
