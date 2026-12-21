import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBall } from './testing/fixtures';

const showNotification = vi.fn();

async function loadHook(permission: NotificationPermission, preference: 'on' | 'off' | null) {
  vi.resetModules();
  const requestPermission = vi.fn(async () => 'granted' as NotificationPermission);
  vi.stubGlobal('Notification', Object.assign(vi.fn(), { permission, requestPermission }));
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ showNotification }) },
  });
  localStorage.clear();
  if (preference) localStorage.setItem('krikbuzz.wicketAlerts', preference);
  const { useWicketAlerts } = await import('./notifications');
  return { useWicketAlerts, requestPermission };
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
}

beforeEach(() => showNotification.mockClear());
afterEach(() => {
  vi.unstubAllGlobals();
  setHidden(false);
});

describe('useWicketAlerts', () => {
  it('notifies for a fresh wicket while the tab is hidden', async () => {
    const { useWicketAlerts } = await loadHook('granted', 'on');
    setHidden(true);
    const { result, rerender } = renderHook(({ ball }) => useWicketAlerts(ball), {
      initialProps: { ball: makeBall(1) },
    });
    expect(result.current.enabled).toBe(true);
    rerender({ ball: makeBall(2, { wicket: true }) });
    await vi.waitFor(() => expect(showNotification).toHaveBeenCalledOnce());
    expect(showNotification.mock.calls[0]![0]).toContain('Wicket!');
  });

  it('stays quiet when the tab is visible, the wicket is old, or alerts are off', async () => {
    const on = await loadHook('granted', 'on');
    const { rerender } = renderHook(({ ball }) => on.useWicketAlerts(ball), {
      initialProps: { ball: makeBall(1) },
    });
    rerender({ ball: makeBall(2, { wicket: true }) });
    setHidden(true);
    const old = new Date(Date.now() - 120_000).toISOString();
    rerender({ ball: makeBall(3, { wicket: true, createdAt: old }) });

    const off = await loadHook('granted', 'off');
    const second = renderHook(({ ball }) => off.useWicketAlerts(ball), {
      initialProps: { ball: makeBall(1) },
    });
    second.rerender({ ball: makeBall(2, { wicket: true }) });
    await act(async () => {});
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('asks for permission when switched on and remembers the choice', async () => {
    const { useWicketAlerts, requestPermission } = await loadHook('default', null);
    const { result } = renderHook(() => useWicketAlerts(undefined));
    await act(() => result.current.toggle());
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(result.current.enabled).toBe(true);
    expect(localStorage.getItem('krikbuzz.wicketAlerts')).toBe('on');
    await act(() => result.current.toggle());
    expect(result.current.enabled).toBe(false);
  });

  it('reports blocked notifications', async () => {
    const { useWicketAlerts } = await loadHook('denied', null);
    const { result } = renderHook(() => useWicketAlerts(undefined));
    expect(result.current.blocked).toBe(true);
    await act(() => result.current.toggle());
    expect(result.current.enabled).toBe(false);
  });
});
