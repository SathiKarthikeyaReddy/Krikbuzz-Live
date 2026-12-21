import { useEffect, useRef, useState } from 'react';
import type { Ball } from './types';

const PREFERENCE_KEY = 'krikbuzz.wicketAlerts';
/** A wicket older than this is part of a catch-up replay, not news. */
const FRESH_MS = 30_000;

export const alertsSupported = 'Notification' in window && 'serviceWorker' in navigator;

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

export interface WicketAlerts {
  supported: boolean;
  enabled: boolean;
  /** The browser has blocked notifications, so the toggle cannot work until the user unblocks them. */
  blocked: boolean;
  toggle: () => Promise<void>;
}

/**
 * Notifies when a wicket falls while the tab is in the background. This is a client-side
 * notification: it needs the page or installed app to be running, because nothing can wake a
 * closed app without a server-sent Web Push subscription.
 */
export function useWicketAlerts(latest: Ball | undefined): WicketAlerts {
  const [enabled, setEnabled] = useState(
    () =>
      alertsSupported &&
      Notification.permission === 'granted' &&
      localStorage.getItem(PREFERENCE_KEY) === 'on',
  );
  const [blocked, setBlocked] = useState(alertsSupported && Notification.permission === 'denied');
  const lastChecked = useRef(0);

  useEffect(() => {
    if (!enabled || !latest || latest.seq <= lastChecked.current) return;
    lastChecked.current = latest.seq;
    const fresh = Date.now() - Date.parse(latest.createdAt) < FRESH_MS;
    if (latest.wicket && fresh && document.hidden) void showWicket(latest);
  }, [enabled, latest]);

  const toggle = async () => {
    if (enabled) {
      localStorage.setItem(PREFERENCE_KEY, 'off');
      setEnabled(false);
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
