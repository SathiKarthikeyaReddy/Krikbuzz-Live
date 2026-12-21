import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { getMatch, listBallsAfter, listMatchSummaries } from '../balls.js';
import type { Db } from '../db.js';
import type { MatchEngine } from '../engine.js';
import { HttpError, parseInput } from '../errors.js';

const sinceSchema = z.object({ since: z.coerce.number().int().min(0).default(0) });
const simulateSchema = z.object({ balls: z.number().int().min(1).max(60).default(1) });

export function matchRoutes(db: Db, engine: MatchEngine, adminOnly: RequestHandler[]): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json({ matches: await listMatchSummaries(db) });
  });

  router.get('/:id/balls', async (req, res) => {
    const { since } = parseInput(sinceSchema, req.query);
    const id = String(req.params.id);
    if (!(await getMatch(db, id)))
      throw new HttpError(404, 'match_not_found', `Match ${id} does not exist`);
    res.json({ balls: await listBallsAfter(db, id, since) });
  });

  router.post('/:id/simulate', ...adminOnly, async (req, res) => {
    const { balls } = parseInput(simulateSchema, req.body ?? {});
    res.status(201).json({ balls: await engine.deliver(String(req.params.id), balls) });
  });

  return router;
}
