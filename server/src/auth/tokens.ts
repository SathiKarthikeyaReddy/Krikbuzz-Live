import jwt from 'jsonwebtoken';
import { z } from 'zod';

const claims = z.object({ sub: z.string().min(1) });

export function signToken(userId: string, secret: string): string {
  return jwt.sign({}, secret, { subject: userId, algorithm: 'HS256', expiresIn: '7d' });
}

/** Returns the user id from a valid token, or null. */
export function verifyToken(token: string, secret: string): string | null {
  try {
    const parsed = claims.safeParse(jwt.verify(token, secret, { algorithms: ['HS256'] }));
    return parsed.success ? parsed.data.sub : null;
  } catch {
    return null;
  }
}
