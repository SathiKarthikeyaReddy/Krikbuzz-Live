/* global self, caches, fetch, clients, URL, Request */
// Caches the app shell and the latest match data so a reload offline still shows the scorecard.
const CACHE = 'krikbuzz-v2';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => clients.claim()),
  );
});

async function networkFirst(request, key) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(key, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(key);
    if (cached) return cached;
    throw err;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const refresh = fetch(request).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  });
  if (cached) {
    refresh.catch(() => {});
    return cached;
  }
  return refresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/matches')) {
    // One entry per endpoint: the balls query string changes on every load.
    event.respondWith(networkFirst(request, new Request(url.origin + url.pathname)));
  } else if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, new Request(url.origin + '/')));
  } else if (!url.pathname.startsWith('/api/') && url.pathname !== '/ws') {
    event.respondWith(staleWhileRevalidate(request));
  }
});

// A wicket alert from the server. Skipped while the app is on screen, where the feed already shows it.
self.addEventListener('push', (event) => {
  const alert = event.data?.json();
  if (!alert) return;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      if (windows.some((w) => w.visibilityState === 'visible')) return undefined;
      return self.registration.showNotification(alert.title, {
        body: alert.body,
        icon: '/icon.svg',
        tag: `wicket-${alert.matchId}`,
        data: { matchId: alert.matchId },
      });
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { matchId } = event.notification.data ?? {};
  const target = matchId ? `/match/${encodeURIComponent(matchId)}` : '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows[0];
      return open ? open.focus() : clients.openWindow(target);
    }),
  );
});
