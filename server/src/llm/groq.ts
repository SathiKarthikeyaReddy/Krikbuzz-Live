import { z } from 'zod';
import { LlmError, type Llm, type LlmRequest } from './types.js';

const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_OUTPUT_TOKENS = 512;
const MAX_ATTEMPTS = 3;
export const RETRY_BASE_DELAY_MS = 400;
/** The longest wait the server's Retry-After header may ask of us before we give up instead. */
const MAX_RETRY_AFTER_MS = 3000;
/** A stalled attempt is abandoned and retried, so it does not use up the caller's whole deadline. */
export const DEFAULT_ATTEMPT_TIMEOUT_MS = 4000;

const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullish() }).optional(),
        finish_reason: z.string().nullish(),
      }),
    )
    .optional(),
});

/** A failure worth retrying; `delayMs` is the server's Retry-After, when it sent one. */
class TransientError extends Error {
  constructor(
    message: string,
    readonly delayMs?: number,
  ) {
    super(message);
  }
}

function isTransient(status: number): boolean {
  return status === 429 || status >= 500;
}

/** Retry-After is given in seconds on Groq's 429 responses. */
function retryAfterMs(res: Response): number | undefined {
  const seconds = Number(res.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new LlmError('Timed out waiting for Groq'));
      },
      { once: true },
    );
  });
}

/**
 * Groq chat completions (OpenAI-compatible API, free tier). Transient failures (network, 429, 5xx,
 * a stalled attempt) are retried with exponential backoff until the request's overall deadline.
 */
export class GroqLlm implements Llm {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly attemptTimeoutMs = DEFAULT_ATTEMPT_TIMEOUT_MS,
  ) {}

  async generate(request: LlmRequest): Promise<string> {
    const signal = AbortSignal.timeout(request.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.attempt(request, signal);
      } catch (err) {
        if (!(err instanceof TransientError) || attempt === MAX_ATTEMPTS)
          throw new LlmError(errorMessage(err));
        const backoff = RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
        if (err.delayMs !== undefined && err.delayMs > MAX_RETRY_AFTER_MS)
          throw new LlmError(errorMessage(err));
        await sleep(Math.max(backoff, err.delayMs ?? 0), signal);
      }
    }
  }

  private async attempt(request: LlmRequest, deadline: AbortSignal): Promise<string> {
    const signal = AbortSignal.any([deadline, AbortSignal.timeout(this.attemptTimeoutMs)]);
    const failure = (err: unknown): Error => {
      if (deadline.aborted) return new LlmError('Timed out waiting for Groq');
      if (signal.aborted) return new TransientError('Groq attempt timed out');
      return new TransientError(`Groq request failed: ${errorMessage(err)}`);
    };
    let res: Response;
    try {
      res = await this.fetchImpl(ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.prompt },
          ],
          temperature: request.json ? 0 : 0.7,
          max_completion_tokens: request.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
          ...(request.json ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal,
      });
    } catch (err) {
      throw failure(err);
    }
    if (!res.ok) {
      const message = `Groq answered HTTP ${res.status}`;
      throw isTransient(res.status)
        ? new TransientError(message, retryAfterMs(res))
        : new LlmError(message);
    }
    const body: unknown = await res.json().catch((err: unknown) => {
      if (signal.aborted) throw failure(err);
      return null;
    });
    const parsed = responseSchema.safeParse(body);
    const choice = parsed.success ? parsed.data.choices?.[0] : undefined;
    const text = choice?.message?.content;
    if (!text) {
      throw new LlmError(
        `Groq returned no text${choice?.finish_reason ? ` (${choice.finish_reason})` : ''}`,
      );
    }
    return text;
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
