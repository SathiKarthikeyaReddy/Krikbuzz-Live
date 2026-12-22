import { describe, expect, it, vi } from 'vitest';
import { GroqLlm } from './groq.js';
import { LlmError } from './types.js';

const ok = (text: string) =>
  new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text } }] }), {
    status: 200,
  });
const status = (code: number) => new Response('{}', { status: code });

const request = { system: 'be brief', prompt: 'hello' };

/** A fetch that never answers until its signal aborts. */
const hang = (_url: string, init: RequestInit) =>
  new Promise<Response>((_resolve, reject) =>
    init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
  );

describe('GroqLlm', () => {
  it('posts a chat completion with the key in the Authorization header and returns the text', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok('hi there'));
    const llm = new GroqLlm('secret-key', 'model-x', fetchMock);

    expect(await llm.generate({ ...request, json: true, maxOutputTokens: 77 })).toBe('hi there');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(url).not.toContain('secret-key');
    expect(init.headers).toMatchObject({ authorization: 'Bearer secret-key' });
    expect(JSON.parse(init.body as string)).toEqual({
      model: 'model-x',
      messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: 'hello' },
      ],
      temperature: 0,
      max_completion_tokens: 77,
      response_format: { type: 'json_object' },
    });
  });

  it('asks for free text at a higher temperature when JSON is not requested', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok('line'));
    await new GroqLlm('k', 'm', fetchMock).generate(request);
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.temperature).toBe(0.7);
    expect(body).not.toHaveProperty('response_format');
  });

  it('retries transient failures and then succeeds', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(status(503))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(ok('finally'));
    const llm = new GroqLlm('k', 'm', fetchMock);
    expect(await llm.generate(request)).toBe('finally');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gives up after three attempts', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(status(429)));
    const llm = new GroqLlm('k', 'm', fetchMock);
    await expect(llm.generate(request)).rejects.toThrow(LlmError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry a rejected request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(status(400));
    const llm = new GroqLlm('k', 'm', fetchMock);
    await expect(llm.generate(request)).rejects.toThrow('HTTP 400');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails with LlmError when the reply has no text, for example a filtered reply', async () => {
    const empty = new Response(
      JSON.stringify({ choices: [{ message: { content: null }, finish_reason: 'length' }] }),
      { status: 200 },
    );
    const llm = new GroqLlm('k', 'm', vi.fn().mockResolvedValue(empty));
    await expect(llm.generate(request)).rejects.toThrow('length');
  });

  it('fails with LlmError when the reply body is not a chat completion', async () => {
    const llm = new GroqLlm(
      'k',
      'm',
      vi.fn().mockResolvedValue(new Response('<html>', { status: 200 })),
    );
    await expect(llm.generate(request)).rejects.toThrow('no text');
  });

  it('honours a short Retry-After on 429 before retrying', async () => {
    const limited = () => new Response('{}', { status: 429, headers: { 'retry-after': '1' } });
    const fetchMock = vi.fn().mockResolvedValueOnce(limited()).mockResolvedValueOnce(ok('later'));
    const started = Date.now();
    expect(await new GroqLlm('k', 'm', fetchMock).generate(request)).toBe('later');
    expect(Date.now() - started).toBeGreaterThanOrEqual(950);
  });

  it('gives up at once when Retry-After is longer than we are willing to wait', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('{}', { status: 429, headers: { 'retry-after': '60' } }));
    await expect(new GroqLlm('k', 'm', fetchMock).generate(request)).rejects.toThrow('HTTP 429');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('abandons a stalled attempt and retries within the deadline', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(hang)
      .mockImplementationOnce(() => Promise.resolve(ok('second try')));
    const llm = new GroqLlm('k', 'm', fetchMock as typeof fetch, 20);
    expect(await llm.generate({ ...request, timeoutMs: 5000 })).toBe('second try');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stops at the deadline', async () => {
    const llm = new GroqLlm('k', 'm', hang as typeof fetch);
    await expect(llm.generate({ ...request, timeoutMs: 30 })).rejects.toThrow('Timed out');
  });
});
