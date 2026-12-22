import WebSocket from 'ws';

export interface WsClient {
  ws: WebSocket;
  messages: Array<Record<string, unknown>>;
  /** Resolves when at least `n` messages have arrived. */
  waitFor(n: number, timeoutMs?: number): Promise<void>;
  closed: Promise<number>;
}

/** Connects to the hub. When `types` is given, only messages of those types are collected. */
export async function connect(url: string, types?: string[]): Promise<WsClient> {
  const ws = new WebSocket(url);
  const messages: Array<Record<string, unknown>> = [];
  const waiters: Array<() => void> = [];
  ws.on('message', (data) => {
    const message = JSON.parse(data.toString()) as Record<string, unknown>;
    if (types && !types.includes(String(message.type))) return;
    messages.push(message);
    waiters.forEach((wake) => wake());
  });
  const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  return {
    ws,
    messages,
    closed,
    waitFor: (n, timeoutMs = 3000) =>
      new Promise<void>((resolve, reject) => {
        const check = () => {
          if (messages.length >= n) resolve();
        };
        waiters.push(check);
        check();
        setTimeout(
          () => reject(new Error(`expected ${n} messages, got ${messages.length}`)),
          timeoutMs,
        ).unref();
      }),
  };
}
