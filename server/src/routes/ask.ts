import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { answerQuestion } from '../ai/ask.js';
import { loadMatchFacts } from '../ai/facts.js';
import { requireMatch } from '../balls.js';
import type { Db } from '../db.js';
import { HttpError, parseInput } from '../errors.js';
import { LlmError, type Llm } from '../llm/types.js';
import { rateLimitPerUserOrIp, SlidingWindowLimiter } from '../ratelimit.js';

const ASK_LIMIT = 5;
const ASK_WINDOW_MS = 60_000;

const askSchema = z.object({ question: z.string().trim().min(1).max(300) });

export function askRoutes(db: Db, llm: Llm, optionalAuth: RequestHandler): Router {
  const router = Router();
  const limit = rateLimitPerUserOrIp(
    new SlidingWindowLimiter(ASK_LIMIT, ASK_WINDOW_MS),
    `You can ask ${ASK_LIMIT} questions per minute`,
  );

  router.post('/:id/ask', optionalAuth, limit, async (req, res) => {
    const { question } = parseInput(askSchema, req.body);
    const match = await requireMatch(db, String(req.params.id));
    const facts = await loadMatchFacts(db, match);
    const answer = await answerQuestion(llm, facts, question).catch((err: unknown) => {
      if (err instanceof LlmError)
        throw new HttpError(503, 'ai_unavailable', 'The assistant is busy, try again shortly');
      throw err;
    });
    res.json({ answer });
  });

  return router;
}
