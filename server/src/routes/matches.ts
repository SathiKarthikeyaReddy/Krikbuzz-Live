import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { listBallsAfter, listMatchSummaries, requireMatch } from '../balls.js';
import { listSummaries } from '../ai/summary.js';
import type { Db } from '../db.js';
import type { MatchEngine } from '../engine.js';
import { parseInput } from '../errors.js';

const sinceSchema = z.object({ since: z.coerce.number().int().min(0).default(0) });
const simulateSchema = z.object({ balls: z.number().int().min(1).max(60).default(1) });

export function matchRoutes(db: Db, engine: MatchEngine, adminOnly: RequestHandler[]): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json({ matches: await listMatchSummaries(db) });
  });

  router.get('/:id/balls', async (req, res) => {
    const { since } = parseInput(sinceSchema, req.query);
    const match = await requireMatch(db, String(req.params.id));
    res.json({ balls: await listBallsAfter(db, match.id, since) });
  });

  router.get('/:id/summaries', async (req, res) => {
    const match = await requireMatch(db, String(req.params.id));
    res.json({ summaries: await listSummaries(db, match.id) });
  });

  router.post('/:id/simulate', ...adminOnly, async (req, res) => {
    const { balls } = parseInput(simulateSchema, req.body ?? {});
    res.status(201).json({ balls: await engine.deliver(String(req.params.id), balls) });
  });

  return router;
}
