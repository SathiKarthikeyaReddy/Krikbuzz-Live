import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBall } from './testing/fixtures';

const showNotification = vi.fn();
const subscription = {
  endpoint: 'https://push.test/e',
  toJSON: () => ({ endpoint: 'https://push.test/e', keys: { p256dh: 'p', auth: 'a' } }),
  unsubscribe: vi.fn(async () => true),
};
const pushManager = {
  getSubscription: vi.fn(async (): Promise<typeof subscription | null> => null),
  subscribe: vi.fn(async (_options: PushSubscriptionOptionsInit) => subscription),
};
const fetchMock = vi.fn();

/** The server has push keys when `pushEnabled`, and answers 404 like a server without them otherwise. */
function serverPush(pushEnabled: boolean) {
  fetchMock.mockImplementation(async (path: string) =>
    pushEnabled || path !== '/api/push/key'
      ? new Response(JSON.stringify({ publicKey: 'AQID' }), { status: 200 })
      : new Response(JSON.stringify({ error: { code: 'push_disabled' } }), { status: 404 }),
  );
}

async function loadHook(permission: NotificationPermission, preference: 'on' | 'off' | null) {
  vi.resetModules();
  const requestPermission = vi.fn(async () => 'granted' as NotificationPermission);
  vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission, requestPermission }));
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ showNotification, pushManager }) },
  });
  localStorage.clear();
  if (preference) localStorage.setItem('krikbuzz.wicketAlerts', preference);
  const { useWicketAlerts } = await import('./notifications');
  return { useWicketAlerts, requestPermission };
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
}

beforeEach(() => {
  showNotification.mockClear();
  pushManager.getSubscription.mockClear();
  pushManager.subscribe.mockClear();
  subscription.unsubscribe.mockClear();
  fetchMock.mockReset();
  serverPush(false);
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  setHidden(false);
});

describe('useWicketAlerts', () => {
  it('notifies for a fresh wicket while the tab is hidden', async () => {
    const { useWicketAlerts } = await loadHook('granted', 'on');
    setHidden(true);
    const { result, rerender } = renderHook(({ ball }) => useWicketAlerts(ball, 'demo'), {
      initialProps: { ball: makeBall(1) },
    });
    expect(result.current.enabled).toBe(true);
    rerender({ ball: makeBall(2, { wicket: true }) });
    await vi.waitFor(() => expect(showNotification).toHaveBeenCalledOnce());
    expect(showNotification.mock.calls[0]![0]).toContain('Wicket!');
  });

  it('stays quiet when the tab is visible, the wicket is old, or alerts are off', async () => {
    const on = await loadHook('granted', 'on');
    const { rerender } = renderHook(({ ball }) => on.useWicketAlerts(ball, 'demo'), {
      initialProps: { ball: makeBall(1) },
    });
    rerender({ ball: makeBall(2, { wicket: true }) });
    setHidden(true);
    const old = new Date(Date.now() - 120_000).toISOString();
    rerender({ ball: makeBall(3, { wicket: true, createdAt: old }) });

    const off = await loadHook('granted', 'off');
    const second = renderHook(({ ball }) => off.useWicketAlerts(ball, 'demo'), {
      initialProps: { ball: makeBall(1) },
    });
    second.rerender({ ball: makeBall(2, { wicket: true }) });
    await act(async () => {});
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('asks for permission when switched on and remembers the choice', async () => {
    const { useWicketAlerts, requestPermission } = await loadHook('default', null);
    const { result } = renderHook(() => useWicketAlerts(undefined, 'demo'));
    await act(() => result.current.toggle());
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(result.current.enabled).toBe(true);
    expect(localStorage.getItem('krikbuzz.wicketAlerts')).toBe('on');
    await act(() => result.current.toggle());
    expect(result.current.enabled).toBe(false);
  });

  it('reports blocked notifications', async () => {
    const { useWicketAlerts } = await loadHook('denied', null);
    const { result } = renderHook(() => useWicketAlerts(undefined, 'demo'));
    expect(result.current.blocked).toBe(true);
    await act(() => result.current.toggle());
    expect(result.current.enabled).toBe(false);
  });

  describe('with server push', () => {
    const calls = (method: string) =>
      fetchMock.mock.calls.filter(([, init]) => (init?.method ?? 'GET') === method);

    it('subscribes through pushManager once permission is granted and posts it to the server', async () => {
      serverPush(true);
      const { useWicketAlerts } = await loadHook('default', null);
      const { result } = renderHook(() => useWicketAlerts(undefined, 'demo'));
      await act(() => result.current.toggle());
      await vi.waitFor(() => expect(pushManager.subscribe).toHaveBeenCalledOnce());
      const options = pushManager.subscribe.mock.calls[0]![0];
      expect(options.userVisibleOnly).toBe(true);
      expect(Array.from(options.applicationServerKey as Uint8Array)).toEqual([1, 2, 3]);
      await vi.waitFor(() => expect(calls('POST')).toHaveLength(1));
      const [path, init] = calls('POST')[0]!;
      expect(path).toBe('/api/push/subscribe');
      expect(JSON.parse(init.body)).toEqual({
        endpoint: 'https://push.test/e',
        keys: { p256dh: 'p', auth: 'a' },
        matchId: 'demo',
      });
    });

    it('leaves the alert to the server and does not notify locally once subscribed', async () => {
      serverPush(true);
      const { useWicketAlerts } = await loadHook('granted', 'on');
      setHidden(true);
      const { rerender } = renderHook(({ ball }) => useWicketAlerts(ball, 'demo'), {
        initialProps: { ball: makeBall(1) },
      });
      await act(() => vi.waitFor(() => expect(calls('POST')).toHaveLength(1)));
      rerender({ ball: makeBall(2, { wicket: true }) });
      await act(async () => {});
      expect(showNotification).not.toHaveBeenCalled();
    });

    it('unsubscribes on the server and in the browser when switched off', async () => {
      serverPush(true);
      pushManager.getSubscription.mockResolvedValue(subscription);
      const { useWicketAlerts } = await loadHook('granted', 'on');
      const { result } = renderHook(() => useWicketAlerts(undefined, 'demo'));
      await act(() => result.current.toggle());
      expect(calls('DELETE')).toHaveLength(1);
      expect(JSON.parse(calls('DELETE')[0]![1].body)).toEqual({ endpoint: 'https://push.test/e' });
      expect(subscription.unsubscribe).toHaveBeenCalledOnce();
      expect(result.current.enabled).toBe(false);
    });

    it('keeps the in-app alert when the server has no push keys', async () => {
      const { useWicketAlerts } = await loadHook('granted', 'on');
      setHidden(true);
      const { rerender } = renderHook(({ ball }) => useWicketAlerts(ball, 'demo'), {
        initialProps: { ball: makeBall(1) },
      });
      await act(async () => {});
      rerender({ ball: makeBall(2, { wicket: true }) });
      await vi.waitFor(() => expect(showNotification).toHaveBeenCalledOnce());
      expect(pushManager.subscribe).not.toHaveBeenCalled();
    });
  });
});
