import { z } from 'zod';
import { LlmError, type Llm, type LlmRequest } from './types.js';

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_OUTPUT_TOKENS = 512;
const MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 400;
/**
 * Most free-tier replies take under a second, but now and then one stalls for 5 to 15 seconds.
 * A stalled attempt is abandoned and retried, so it does not use up the caller's whole deadline.
 */
const DEFAULT_ATTEMPT_TIMEOUT_MS = 2500;

const responseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: z.array(z.object({ text: z.string().optional() })) }).optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
});

/** A failure worth retrying. */
class TransientError extends Error {}

function isTransient(status: number): boolean {
  return status === 429 || status >= 500;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new LlmError('Timed out waiting for Gemini'));
      },
      { once: true },
    );
  });
}

/**
 * Gemini generateContent over REST (free tier). Transient failures (network, 429, 5xx, a stalled
 * attempt) are retried with exponential backoff until the request's overall deadline.
 */
export class GeminiLlm implements Llm {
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
        await sleep(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1), signal);
      }
    }
  }

  private async attempt(request: LlmRequest, deadline: AbortSignal): Promise<string> {
    const signal = AbortSignal.any([deadline, AbortSignal.timeout(this.attemptTimeoutMs)]);
    const failure = (err: unknown): Error => {
      if (deadline.aborted) return new LlmError('Timed out waiting for Gemini');
      if (signal.aborted) return new TransientError('Gemini attempt timed out');
      return new TransientError(`Gemini request failed: ${errorMessage(err)}`);
    };
    let res: Response;
    try {
      res = await this.fetchImpl(`${ENDPOINT}/${encodeURIComponent(this.model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: request.system }] },
          contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
          generationConfig: {
            temperature: request.json ? 0 : 0.7,
            maxOutputTokens: request.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
            ...(request.json ? { responseMimeType: 'application/json' } : {}),
          },
        }),
        signal,
      });
    } catch (err) {
      throw failure(err);
    }
    if (!res.ok) {
      const message = `Gemini answered HTTP ${res.status}`;
      throw isTransient(res.status) ? new TransientError(message) : new LlmError(message);
    }
    const body: unknown = await res.json().catch((err: unknown) => {
      if (signal.aborted) throw failure(err);
      return null;
    });
    const parsed = responseSchema.safeParse(body);
    const candidate = parsed.success ? parsed.data.candidates?.[0] : undefined;
    const text = candidate?.content?.parts.map((p) => p.text ?? '').join('');
    if (!text) {
      throw new LlmError(
        `Gemini returned no text${candidate?.finishReason ? ` (${candidate.finishReason})` : ''}`,
      );
    }
    return text;
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
