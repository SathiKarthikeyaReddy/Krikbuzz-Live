import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { requireMatch } from '../balls.js';
import { insertChatMessage, listChatHistory } from '../chat.js';
import type { Db } from '../db.js';
import { HttpError, parseInput } from '../errors.js';
import { LlmError, type Llm } from '../llm/types.js';
import { isMessageAllowed } from '../moderation/moderate.js';
import type { LiveBus } from '../realtime/bus.js';
import { rateLimitPerUser, SlidingWindowLimiter } from '../ratelimit.js';

const CHAT_LIMIT = 5;
const CHAT_WINDOW_MS = 10_000;

const chatSchema = z.object({ text: z.string().trim().min(1).max(280) });

export function chatRoutes(db: Db, bus: LiveBus, llm: Llm, auth: RequestHandler): Router {
  const router = Router();
  const limit = rateLimitPerUser(
    new SlidingWindowLimiter(CHAT_LIMIT, CHAT_WINDOW_MS),
    `You can send ${CHAT_LIMIT} messages every ${CHAT_WINDOW_MS / 1000} seconds`,
  );

  router.get('/:id/chat', async (req, res) => {
    const match = await requireMatch(db, String(req.params.id));
    res.json({ messages: await listChatHistory(db, match.id) });
  });

  // Rate limiting runs before moderation so spam cannot use up the model's call budget.
  router.post('/:id/chat', auth, limit, async (req, res) => {
    const { text } = parseInput(chatSchema, req.body);
    const match = await requireMatch(db, String(req.params.id));
    const allowed = await isMessageAllowed(llm, text).catch((err: unknown) => {
      if (err instanceof LlmError)
        throw new HttpError(503, 'moderation_unavailable', 'Chat is paused, try again shortly');
      throw err;
    });
    if (!allowed)
      throw new HttpError(
        422,
        'message_rejected',
        'Message rejected: abusive language is not allowed',
      );
    const message = await insertChatMessage(db, {
      matchId: match.id,
      userId: req.user!.id,
      text,
    });
    await bus.publishEvent({ type: 'chat', ...message });
    res.status(201).json({ message });
  });

  return router;
}
