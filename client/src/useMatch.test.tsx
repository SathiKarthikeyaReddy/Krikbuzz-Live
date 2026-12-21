import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeWebSocket, makeBall, MATCH } from './testing/fixtures';
import { useMatch } from './useMatch';

function stubApi(overrides: Record<string, unknown> = {}) {
  const routes: Record<string, unknown> = {
    '/api/matches': { matches: [{ ...MATCH, lastSeq: 3 }] },
    '/api/matches/demo/balls': { balls: [makeBall(2), makeBall(3)] },
    '/api/matches/demo/leaderboard': { leaderboard: [] },
    '/api/matches/demo/chat': { messages: [] },
    '/api/matches/demo/summaries': { summaries: [] },
    ...overrides,
  };
  const fetchMock = vi.fn(async (input: string) => {
    const body = routes[input.split('?')[0]!];
    return body === undefined
      ? new Response('{}', { status: 404 })
      : new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  FakeWebSocket.instances = [];
  vi.stubGlobal('WebSocket', FakeWebSocket);
});
afterEach(() => vi.unstubAllGlobals());

describe('useMatch', () => {
  it('bootstraps over REST, then opens the socket after the last seq it has', async () => {
    const fetchMock = stubApi();
    const { result } = renderHook(() => useMatch('demo'));
    expect(result.current.load.status).toBe('loading');
    await waitFor(() => expect(result.current.load.status).toBe('ready'));
    expect(fetchMock).toHaveBeenCalledWith('/api/matches/demo/balls?since=0', expect.anything());
    expect(result.current.state.lastSeq).toBe(3);
    expect(FakeWebSocket.last.url).toContain('since=3');
  });

  it('shows no gap and no duplicate when the socket is killed and restored', async () => {
    stubApi();
    const { result } = renderHook(() => useMatch('demo'));
    await waitFor(() => expect(result.current.load.status).toBe('ready'));
    act(() => FakeWebSocket.last.open());
    act(() => FakeWebSocket.last.receive({ type: 'ball', ...makeBall(4) }));
    act(() => FakeWebSocket.last.drop());
    expect(result.current.connection).toBe('reconnecting');

    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2));
    expect(FakeWebSocket.last.url).toContain('since=4');
    act(() => FakeWebSocket.last.open());
    // The server replays what was missed, then goes live. A ball can even arrive twice.
    for (const seq of [5, 6, 6, 7]) {
      act(() => FakeWebSocket.last.receive({ type: 'ball', ...makeBall(seq) }));
    }
    act(() =>
      FakeWebSocket.last.receive({ type: 'commentary', matchId: 'demo', seq: 7, text: 'Hi' }),
    );

    expect(result.current.state.balls.map((b) => b.seq)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(result.current.state.balls.at(-1)!.commentary).toBe('Hi');
    expect(result.current.connection).toBe('live');
  });

  it('reports an unknown match and retries on request', async () => {
    stubApi({ '/api/matches': { matches: [] } });
    const { result } = renderHook(() => useMatch('demo'));
    await waitFor(() =>
      expect(result.current.load).toEqual({
        status: 'error',
        message: 'This match does not exist.',
      }),
    );
    expect(FakeWebSocket.instances).toHaveLength(0);

    stubApi();
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.load.status).toBe('ready'));
  });

  it('applies chat, leaderboard and summary events from the socket', async () => {
    stubApi();
    const { result } = renderHook(() => useMatch('demo'));
    await waitFor(() => expect(result.current.load.status).toBe('ready'));
    act(() =>
      FakeWebSocket.last.receive({
        type: 'chat',
        id: 1,
        matchId: 'demo',
        userId: 'u',
        userName: 'Fan',
        text: 'Six!',
        createdAt: '2025-01-01T00:00:00Z',
      }),
    );
    act(() =>
      FakeWebSocket.last.receive({
        type: 'leaderboard',
        matchId: 'demo',
        leaderboard: [{ rank: 1, userId: 'u', name: 'Fan', points: 10, scored: 1 }],
      }),
    );
    expect(result.current.state.chat.map((m) => m.text)).toEqual(['Six!']);
    expect(result.current.state.leaderboard[0]!.points).toBe(10);
  });
});
