import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Db } from '../db.js';
import { HttpError } from '../errors.js';
import { verifyToken } from './tokens.js';
import { findUserById, type Role, type User } from './users.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
  }
}

export function requireAuth(db: Db, jwtSecret: string): RequestHandler {
  return authenticate(db, jwtSecret, true);
}

/** Like requireAuth, but a request without an Authorization header goes on as anonymous. A bad token is still refused. */
export function optionalAuth(db: Db, jwtSecret: string): RequestHandler {
  return authenticate(db, jwtSecret, false);
}

function authenticate(db: Db, jwtSecret: string, required: boolean): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.header('authorization') ?? '';
    if (!required && header === '') return next();
    const [scheme, token] = header.split(' ');
    const userId =
      scheme?.toLowerCase() === 'bearer' && token ? verifyToken(token, jwtSecret) : null;
    // The role is read from the database on every request so a role change takes effect at once.
    const user = userId ? await findUserById(db, userId) : null;
    if (!user) throw new HttpError(401, 'unauthorized', 'Sign in to continue');
    req.user = user;
    next();
  };
}

export function requireRole(role: Role): RequestHandler {
  return (req, _res, next) => {
    if (req.user?.role !== role)
      throw new HttpError(403, 'forbidden', `This action needs the ${role} role`);
    next();
  };
}
