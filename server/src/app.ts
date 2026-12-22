import express, { type Express } from 'express';
import { optionalAuth, requireAuth, requireRole } from './auth/middleware.js';
import type { Config } from './config.js';
import type { Db } from './db.js';
import type { MatchEngine } from './engine.js';
import { errorHandler, HttpError } from './errors.js';
import type { Llm } from './llm/types.js';
import type { LiveBus } from './realtime/bus.js';
import { askRoutes } from './routes/ask.js';
import { authRoutes } from './routes/auth.js';
import { chatRoutes } from './routes/chat.js';
import { matchRoutes } from './routes/matches.js';
import { predictionRoutes } from './routes/predictions.js';
import { pushRoutes } from './routes/push.js';
import { serveClient } from './static.js';

export interface AppDeps {
  config: Config;
  db: Db;
  engine: MatchEngine;
  bus: LiveBus;
  /** Model used for chat moderation and Ask the match. */
  llm: Llm;
  /** Directory of the built client. When set, the app serves it with a single-page fallback. */
  clientDir?: string;
}

export function createApp({ config, db, engine, bus, llm, clientDir }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  // Render terminates TLS in front of one proxy hop; without this every client shares its address.
  app.set('trust proxy', config.trustProxy);
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use('/api/auth', authRoutes(db, config.jwtSecret));
  const auth = requireAuth(db, config.jwtSecret);
  app.use('/api/matches', matchRoutes(db, engine, [auth, requireRole('admin')]));
  app.use('/api/matches', predictionRoutes(db, auth));
  app.use('/api/matches', chatRoutes(db, bus, llm, auth));
  app.use('/api/matches', askRoutes(db, llm, optionalAuth(db, config.jwtSecret)));
  app.use('/api/push', pushRoutes(db, config.vapid?.publicKey));
  app.use('/api', () => {
    throw new HttpError(404, 'not_found', 'No such endpoint');
  });
  if (clientDir) serveClient(app, clientDir);
  app.use(errorHandler);
  return app;
}
