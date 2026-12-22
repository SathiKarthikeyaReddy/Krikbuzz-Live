import { describe, expect, it, vi } from 'vitest';
import { GeminiLlm } from './gemini.js';
import { LlmError } from './types.js';

const ok = (text: string) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), {
    status: 200,
  });
const status = (code: number) => new Response('{}', { status: code });

const request = { system: 'be brief', prompt: 'hello' };

/** A fetch that never answers until its signal aborts. */
const hang = (_url: string, init: RequestInit) =>
  new Promise<Response>((_resolve, reject) =>
    init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
  );

describe('GeminiLlm', () => {
  it('posts to generateContent with the key in a header and returns the text', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok('hi there'));
    const llm = new GeminiLlm('secret-key', 'model-x', fetchMock);

    expect(await llm.generate({ ...request, json: true, maxOutputTokens: 77 })).toBe('hi there');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/model-x:generateContent',
    );
    expect(url).not.toContain('secret-key');
    expect(init.headers).toMatchObject({ 'x-goog-api-key': 'secret-key' });
    expect(JSON.parse(init.body as string)).toEqual({
      systemInstruction: { parts: [{ text: 'be brief' }] },
      contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 77,
        responseMimeType: 'application/json',
      },
    });
  });

  it('retries transient failures and then succeeds', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(status(503))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(ok('finally'));
    const llm = new GeminiLlm('k', 'm', fetchMock);
    expect(await llm.generate(request)).toBe('finally');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gives up after three attempts', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(status(429)));
    const llm = new GeminiLlm('k', 'm', fetchMock);
    await expect(llm.generate(request)).rejects.toThrow(LlmError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry a rejected request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(status(400));
    const llm = new GeminiLlm('k', 'm', fetchMock);
    await expect(llm.generate(request)).rejects.toThrow('HTTP 400');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails with LlmError when the reply has no text, for example a safety block', async () => {
    const blocked = new Response(JSON.stringify({ candidates: [{ finishReason: 'SAFETY' }] }), {
      status: 200,
    });
    const llm = new GeminiLlm('k', 'm', vi.fn().mockResolvedValue(blocked));
    await expect(llm.generate(request)).rejects.toThrow('SAFETY');
  });

  it('abandons a stalled attempt and retries within the deadline', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(hang)
      .mockImplementationOnce(() => Promise.resolve(ok('second try')));
    const llm = new GeminiLlm('k', 'm', fetchMock as typeof fetch, 20);
    expect(await llm.generate({ ...request, timeoutMs: 5000 })).toBe('second try');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stops at the deadline', async () => {
    const llm = new GeminiLlm('k', 'm', hang as typeof fetch);
    await expect(llm.generate({ ...request, timeoutMs: 30 })).rejects.toThrow('Timed out');
  });
});
