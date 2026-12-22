import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { requireMatch } from '../balls.js';
import type { Db } from '../db.js';
import { HttpError, parseInput } from '../errors.js';
import { BUCKETS } from '../predictions/buckets.js';
import { getLeaderboard } from '../predictions/leaderboard.js';
import { insertPrediction, listPredictionsByUser, nextOpenOver } from '../predictions/store.js';

const predictionSchema = z.object({
  innings: z.number().int().min(1),
  over: z.number().int().min(0),
  bucket: z.enum(BUCKETS),
});

export function predictionRoutes(db: Db, auth: RequestHandler): Router {
  const router = Router();

  router.post('/:id/predictions', auth, async (req, res) => {
    const input = parseInput(predictionSchema, req.body);
    const match = await requireMatch(db, String(req.params.id));
    const open = await nextOpenOver(db, match);
    if (input.innings > open.innings || (input.innings === open.innings && input.over > open.over))
      throw new HttpError(409, 'over_not_open', 'Only the next over can be predicted');
    if (input.innings < open.innings || input.over < open.over)
      throw new HttpError(409, 'over_locked', 'That over has already started');

    const result = await insertPrediction(db, {
      ...input,
      userId: req.user!.id,
      matchId: match.id,
    });
    if (result === 'duplicate')
      throw new HttpError(409, 'already_predicted', 'You already predicted this over');
    if (result === 'locked')
      throw new HttpError(409, 'over_locked', 'That over has already started');
    res.status(201).json({ prediction: input });
  });

  router.get('/:id/predictions/mine', auth, async (req, res) => {
    const match = await requireMatch(db, String(req.params.id));
    res.json({ predictions: await listPredictionsByUser(db, match.id, req.user!.id) });
  });

  router.get('/:id/leaderboard', async (req, res) => {
    const match = await requireMatch(db, String(req.params.id));
    res.json({ leaderboard: await getLeaderboard(db, match.id) });
  });

  return router;
}
