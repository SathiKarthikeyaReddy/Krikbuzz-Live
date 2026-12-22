import type {
  Ball,
  Bucket,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  Match,
  MyPrediction,
  User,
} from './types';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Seconds to wait before retrying, when the server sent Retry-After. */
    readonly retryAfter: number | null = null,
  ) {
    super(message);
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  token?: string | null;
}

async function request<T>(path: string, { method = 'GET', body, token }: RequestOptions = {}) {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'You appear to be offline. Check your connection.');
  }
  const payload: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (payload as { error?: { code?: string; message?: string } } | null)?.error;
    const retryAfter = Number(res.headers.get('Retry-After'));
    throw new ApiError(
      res.status,
      error?.code ?? 'unknown',
      error?.message ?? 'Something went wrong. Please try again.',
      retryAfter > 0 ? retryAfter : null,
    );
  }
  return payload as T;
}

const matchPath = (matchId: string) => `/api/matches/${encodeURIComponent(matchId)}`;

export interface Session {
  token: string;
  user: User;
}

export const api = {
  signup: (input: { name: string; email: string; password: string }) =>
    request<Session>('/api/auth/signup', { method: 'POST', body: input }),
  login: (input: { email: string; password: string }) =>
    request<Session>('/api/auth/login', { method: 'POST', body: input }),
  matches: () => request<{ matches: Match[] }>('/api/matches').then((r) => r.matches),
  balls: (matchId: string, since: number) =>
    request<{ balls: Ball[] }>(`${matchPath(matchId)}/balls?since=${since}`).then((r) => r.balls),
  leaderboard: (matchId: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(`${matchPath(matchId)}/leaderboard`).then(
      (r) => r.leaderboard,
    ),
  chatHistory: (matchId: string) =>
    request<{ messages: ChatMessage[] }>(`${matchPath(matchId)}/chat`).then((r) => r.messages),
  summaries: (matchId: string) =>
    request<{ summaries: InningsSummary[] }>(`${matchPath(matchId)}/summaries`).then(
      (r) => r.summaries,
    ),
  predict: (
    matchId: string,
    token: string,
    input: { innings: number; over: number; bucket: Bucket },
  ) =>
    request<unknown>(`${matchPath(matchId)}/predictions`, { method: 'POST', body: input, token }),
  myPredictions: (matchId: string, token: string) =>
    request<{ predictions: MyPrediction[] }>(`${matchPath(matchId)}/predictions/mine`, {
      token,
    }).then((r) => r.predictions),
  sendChat: (matchId: string, token: string, text: string) =>
    request<unknown>(`${matchPath(matchId)}/chat`, { method: 'POST', body: { text }, token }),
  ask: (matchId: string, token: string | null, question: string) =>
    request<{ answer: string }>(`${matchPath(matchId)}/ask`, {
      method: 'POST',
      body: { question },
      token,
    }).then((r) => r.answer),
  pushKey: () => request<{ publicKey: string }>('/api/push/key').then((r) => r.publicKey),
  pushSubscribe: (subscription: PushSubscriptionJSON, matchId: string) =>
    request<unknown>('/api/push/subscribe', { method: 'POST', body: { ...subscription, matchId } }),
  pushUnsubscribe: (endpoint: string) =>
    request<unknown>('/api/push/subscribe', { method: 'DELETE', body: { endpoint } }),
  simulate: (matchId: string, token: string, balls: number) =>
    request<unknown>(`${matchPath(matchId)}/simulate`, { method: 'POST', body: { balls }, token }),
};
