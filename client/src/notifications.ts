import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { Ball } from './types';

const PREFERENCE_KEY = 'krikbuzz.wicketAlerts';
/** A wicket older than this is part of a catch-up replay, not news. */
const FRESH_MS = 30_000;

const alertsSupported = 'Notification' in window && 'serviceWorker' in navigator;

async function showWicket(ball: Ball): Promise<void> {
  const { scoreboard } = ball;
  const title = `Wicket! ${scoreboard.battingTeam} ${scoreboard.runs}/${scoreboard.wickets}`;
  const options = {
    body: `${ball.batter} is out, ${ball.bowler} bowling (${scoreboard.overs} overs)`,
    icon: '/icon.svg',
    tag: 'wicket',
  };
  const registration = await navigator.serviceWorker.getRegistration();
  if (registration) await registration.showNotification(title, options);
  else new Notification(title, options);
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(padded);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

/**
 * Registers this browser for server-sent Web Push wicket alerts, which arrive even when the app
 * is closed. Returns false when push is unavailable (no server keys, unsupported browser).
 */
async function subscribePush(matchId: string): Promise<boolean> {
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.pushManager) return false;
    const key = await api.pushKey();
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key),
      }));
    await api.pushSubscribe(subscription.toJSON(), matchId);
    return true;
  } catch {
    return false;
  }
}

async function unsubscribePush(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) return;
    await api.pushUnsubscribe(subscription.endpoint);
    await subscription.unsubscribe();
  } catch {
    // The server drops a dead subscription on its next send, so there is nothing to retry.
  }
}

export interface WicketAlerts {
  supported: boolean;
  enabled: boolean;
  /** The browser has blocked notifications, so the toggle cannot work until the user unblocks them. */
  blocked: boolean;
  toggle: () => Promise<void>;
}

/**
 * Alerts when a wicket falls. With server Web Push available the server sends the alert, even
 * when the app is closed. Otherwise the page notifies itself while the tab is in the background,
 * which needs the page or installed app to be running.
 */
export function useWicketAlerts(latest: Ball | undefined, matchId: string): WicketAlerts {
  const [enabled, setEnabled] = useState(
    () =>
      alertsSupported &&
      Notification.permission === 'granted' &&
      localStorage.getItem(PREFERENCE_KEY) === 'on',
  );
  const [blocked, setBlocked] = useState(alertsSupported && Notification.permission === 'denied');
  const [pushing, setPushing] = useState(false);
  const lastChecked = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void subscribePush(matchId).then((subscribed) => {
      if (current) setPushing(subscribed);
    });
    return () => {
      current = false;
    };
  }, [enabled, matchId]);

  useEffect(() => {
    if (!enabled || pushing || !latest || latest.seq <= lastChecked.current) return;
    lastChecked.current = latest.seq;
    const fresh = Date.now() - Date.parse(latest.createdAt) < FRESH_MS;
    if (latest.wicket && fresh && document.hidden) void showWicket(latest);
  }, [enabled, pushing, latest]);

  const toggle = async () => {
    if (enabled) {
      localStorage.setItem(PREFERENCE_KEY, 'off');
      setEnabled(false);
      setPushing(false);
      await unsubscribePush();
      return;
    }
    const permission =
      Notification.permission === 'default'
        ? await Notification.requestPermission()
        : Notification.permission;
    setBlocked(permission === 'denied');
    if (permission === 'granted') {
      localStorage.setItem(PREFERENCE_KEY, 'on');
      setEnabled(true);
    }
  };

  return { supported: alertsSupported, enabled, blocked, toggle };
}
