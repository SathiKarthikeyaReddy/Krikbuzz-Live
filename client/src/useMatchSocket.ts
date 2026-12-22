import { useEffect, useRef, useState } from 'react';
import type { ServerMessage } from './types';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting';

const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 15_000;

export function reconnectDelay(attempt: number, random = Math.random): number {
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt);
  return ceiling / 2 + (random() * ceiling) / 2;
}

export function socketUrl(matchId: string, since: number, location = window.location): string {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const query = new URLSearchParams({ matchId, since: String(since) });
  return `${scheme}://${location.host}/ws?${query}`;
}

function parseMessage(data: unknown): ServerMessage | null {
  if (typeof data !== 'string') return null;
  try {
    const message: unknown = JSON.parse(data);
    return typeof (message as { type?: unknown } | null)?.type === 'string'
      ? (message as ServerMessage)
      : null;
  } catch {
    return null;
  }
}

/**
 * Keeps a socket to the match room open. Every (re)connect asks for `since=<getSince()>`, so the
 * server replays the balls missed while offline before sending live ones. Retries use exponential
 * backoff with jitter and restart at once when the browser comes back online.
 */
export function useMatchSocket(
  matchId: string,
  enabled: boolean,
  getSince: () => number,
  onMessage: (message: ServerMessage) => void,
): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const handlers = useRef({ getSince, onMessage });
  useEffect(() => {
    handlers.current = { getSince, onMessage };
  });

  useEffect(() => {
    if (!enabled) return;
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false;

    const connect = () => {
      clearTimeout(timer);
      socket = new WebSocket(socketUrl(matchId, handlers.current.getSince()));
      socket.onopen = () => {
        attempt = 0;
        setStatus('live');
      };
      socket.onmessage = (event) => {
        const message = parseMessage(event.data);
        if (message) handlers.current.onMessage(message);
      };
      socket.onclose = () => {
        if (stopped) return;
        setStatus('reconnecting');
        timer = setTimeout(connect, reconnectDelay(attempt++));
      };
    };
    const onOnline = () => {
      if (socket && socket.readyState !== WebSocket.CLOSED) return;
      attempt = 0;
      connect();
    };

    connect();
    window.addEventListener('online', onOnline);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      socket?.close();
    };
  }, [matchId, enabled]);

  return status;
}
