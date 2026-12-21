import express, { type Express } from 'express';
import { requireAuth, requireRole } from './auth/middleware.js';
import type { Config } from './config.js';
import type { Db } from './db.js';
import type { MatchEngine } from './engine.js';
import { errorHandler, HttpError } from './errors.js';
import { authRoutes } from './routes/auth.js';
import { matchRoutes } from './routes/matches.js';

export interface AppDeps {
  config: Config;
  db: Db;
  engine: MatchEngine;
}

export function createApp({ config, db, engine }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use('/api/auth', authRoutes(db, config.jwtSecret));
  app.use(
    '/api/matches',
    matchRoutes(db, engine, [requireAuth(db, config.jwtSecret), requireRole('admin')]),
  );
  app.use('/api', () => {
    throw new HttpError(404, 'not_found', 'No such endpoint');
  });
  app.use(errorHandler);
  return app;
}
