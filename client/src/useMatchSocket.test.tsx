import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeWebSocket } from './testing/fixtures';
import { reconnectDelay, socketUrl, useMatchSocket } from './useMatchSocket';

beforeEach(() => {
  vi.useFakeTimers();
  FakeWebSocket.instances = [];
  vi.stubGlobal('WebSocket', FakeWebSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('reconnectDelay', () => {
  it('grows exponentially with jitter and is capped', () => {
    expect(reconnectDelay(0, () => 0)).toBe(250);
    expect(reconnectDelay(0, () => 1)).toBe(500);
    expect(reconnectDelay(2, () => 1)).toBe(2000);
    expect(reconnectDelay(20, () => 1)).toBe(15_000);
  });
});

describe('socketUrl', () => {
  it('uses wss on https and carries matchId and since', () => {
    const url = socketUrl('demo', 42, { protocol: 'https:', host: 'x.test' } as Location);
    expect(url).toBe('wss://x.test/ws?matchId=demo&since=42');
  });
});

describe('useMatchSocket', () => {
  it('reports live once open and reconnects from the latest seq after a drop', () => {
    let since = 0;
    const onMessage = vi.fn();
    const { result } = renderHook(() => useMatchSocket('demo', true, () => since, onMessage));
    expect(result.current).toBe('connecting');
    expect(FakeWebSocket.last.url).toContain('since=0');

    act(() => FakeWebSocket.last.open());
    expect(result.current).toBe('live');
    act(() => FakeWebSocket.last.receive({ type: 'ball', seq: 7 }));
    expect(onMessage).toHaveBeenCalledWith({ type: 'ball', seq: 7 });

    since = 7;
    act(() => FakeWebSocket.last.drop());
    expect(result.current).toBe('reconnecting');
    expect(FakeWebSocket.instances).toHaveLength(1);

    act(() => vi.advanceTimersByTime(600));
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(FakeWebSocket.last.url).toContain('since=7');
    act(() => FakeWebSocket.last.open());
    expect(result.current).toBe('live');
  });

  it('backs off further after each failed attempt', () => {
    renderHook(() => useMatchSocket('demo', true, () => 0, vi.fn()));
    act(() => FakeWebSocket.last.drop());
    act(() => vi.advanceTimersByTime(1000));
    expect(FakeWebSocket.instances).toHaveLength(2);
    act(() => FakeWebSocket.last.drop());
    act(() => vi.advanceTimersByTime(499));
    expect(FakeWebSocket.instances).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1500));
    expect(FakeWebSocket.instances).toHaveLength(3);
  });

  it('ignores frames that are not JSON messages', () => {
    const onMessage = vi.fn();
    renderHook(() => useMatchSocket('demo', true, () => 0, onMessage));
    act(() => {
      FakeWebSocket.last.onmessage?.({ data: 'not json' });
      FakeWebSocket.last.onmessage?.({ data: '{"no":"type"}' });
    });
    expect(onMessage).not.toHaveBeenCalled();
  });

  it('reconnects at once when the browser comes back online', () => {
    renderHook(() => useMatchSocket('demo', true, () => 0, vi.fn()));
    act(() => FakeWebSocket.last.drop());
    act(() => window.dispatchEvent(new Event('online')));
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('does not connect while disabled and stops retrying after unmount', () => {
    const { unmount } = renderHook(() => useMatchSocket('demo', false, () => 0, vi.fn()));
    expect(FakeWebSocket.instances).toHaveLength(0);
    const enabled = renderHook(() => useMatchSocket('demo', true, () => 0, vi.fn()));
    act(() => FakeWebSocket.last.drop());
    enabled.unmount();
    unmount();
    act(() => vi.advanceTimersByTime(60_000));
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});
