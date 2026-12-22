# Krikbuzz Live client

React + Vite, mobile-first (usable from 360px wide). No UI library, no web fonts, no paid services.

## Run

- `npm run dev -w client` starts Vite on port 5173 and proxies `/api` and `/ws` to the server on
  `http://localhost:3000` (override with `API_TARGET`). Start the server with `npm run dev`.
- `npm run build` builds the client into `client/dist`. In production the server serves that folder
  with a single-page fallback, so one origin hosts the site, the API and the WebSocket.

## Live feed and reconnects

`useMatch` loads the recent balls, chat and leaderboard over REST, then `useMatchSocket` opens
`/ws?matchId=<id>&since=<lastSeq>`. After a drop it retries with exponential backoff and jitter (and
immediately when the browser goes back online), asking for everything after the last seq it holds.
The reducer drops any seq it has already seen, so replayed and live frames never duplicate a ball.

## PWA and offline

`public/sw.js` caches the app shell and the latest `/api/matches*` responses (network first). After
one visit, reloading offline shows the last scorecard and feed. The service worker is registered in
production builds only.

## Wicket notifications

When the server has `VAPID_*` keys, turning alerts on subscribes the browser to Web Push for the
current match, so wicket alerts arrive even when the app is closed (the service worker shows them
unless the app is on screen). Without server keys, or when subscribing fails, alerts use the
Notification API through the service worker and fire only when a wicket arrives over the open
socket while the tab is in the background. The server accepts only subscriptions from the push
services of Chrome, Firefox, Safari and Edge.

## Voice

"Ask the match" has a Speak button where the browser supports the Web Speech API (Chrome, Edge and
Safari). Elsewhere the button is not shown.
