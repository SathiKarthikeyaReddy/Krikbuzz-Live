# Krikbuzz Live

A real-time cricket match centre. Fans follow a ball-by-ball feed over WebSocket, predict the runs
in the next over, chat, and ask an AI questions that it answers only from the scorecard.
A demo match (`demo`, five overs an innings) is simulated forever so there is always something live.

- Server: Node 22+, TypeScript, Express 5, `ws`, Postgres (Supabase), Groq (free tier).
- Client: React 19, Vite, installable PWA (see [client/README.md](client/README.md)).
- One Render web service hosts the API, the WebSocket and the built client on a single origin.
- How it works, the data model and what breaks at 100,000 fans: [ARCHITECTURE.md](ARCHITECTURE.md).

## Setup

You need Node 22 or newer, a Postgres database and a Groq API key. Supabase and Groq
both have free tiers.

```bash
cp .env.example .env     # then fill in the values below
npm ci
npm run migrate          # creates the tables, the demo match and the demo fans
npm run dev              # API and WebSocket on :3000, simulator running
npm run dev -w client    # in a second terminal: Vite on :5173, proxied to :3000
```

For one process that serves everything, as in production: `npm run build && npm start`, then open
<http://localhost:3000>.

### Environment (`.env.example`)

`.env` is git-ignored. Never commit it.

| Variable                     | Required | Meaning                                                                                                                                              |
| ---------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`               | yes      | Postgres URL. On Supabase use the **session pooler** (port 5432); the leader lock needs a session-mode connection.                                   |
| `GROQ_API_KEY`               | yes      | Key from <https://console.groq.com/keys>.                                                                                                            |
| `JWT_SECRET`                 | yes      | At least 16 random characters, signs login tokens (`openssl rand -hex 32`).                                                                          |
| `ADMIN_EMAIL`                | no       | Together with `ADMIN_PASSWORD`, creates or resets the admin account on every start. Without both there is no admin.                                  |
| `ADMIN_PASSWORD`             | no       | At least 8 characters. Choose your own; nothing in the repository is an admin password.                                                              |
| `GROQ_MODEL`                 | no       | Chat moderation and Ask the match. Default `llama-3.3-70b-versatile`.                                                                                |
| `GROQ_COMMENTARY_MODEL`      | no       | Commentary and summaries. Default `llama-3.1-8b-instant`.                                                                                            |
| `LLM_BACKGROUND_PER_MINUTE`  | no       | Model calls per minute for commentary and summaries. Default 24.                                                                                     |
| `LLM_INTERACTIVE_PER_MINUTE` | no       | Model calls per minute for chat moderation and Ask the match. Default 10.                                                                            |
| `PORT`                       | no       | Default 3000.                                                                                                                                        |
| `SIM_INTERVAL_MS`            | no       | Milliseconds between simulated balls. Default 3000.                                                                                                  |
| `SIMULATOR`                  | no       | `off` stops the demo simulator.                                                                                                                      |
| `TRUST_PROXY`                | no       | Proxies in front of the app whose `X-Forwarded-For` entries are trusted for per-address limits. Default 1 (Render). 0 for direct connections.        |
| `REDIS_URL`                  | no       | Shares the WebSocket fan-out between instances. Empty means one instance and an in-process bus (see [Scaling](#scaling-g1)).                         |
| `VAPID_PUBLIC_KEY`           | no       | Web Push wicket alerts that arrive with the app closed. Set all three `VAPID_*` variables or none. Generate with `npx web-push generate-vapid-keys`. |
| `VAPID_PRIVATE_KEY`          | no       | Private half of the VAPID key pair. Keep it secret.                                                                                                  |
| `VAPID_SUBJECT`              | no       | A `mailto:` address or `https://` URL that push services can use to contact you.                                                                     |

### Test logins

| Role  | Email                 | Password              |
| ----- | --------------------- | --------------------- |
| Fan   | `asha@krikbuzz.live`  | `demo-fan-1`          |
| Fan   | `bilal@krikbuzz.live` | `demo-fan-2`          |
| Admin | your `ADMIN_EMAIL`    | your `ADMIN_PASSWORD` |

The two fans are public demo accounts created by `npm run migrate` and on every server start; anyone
can also sign up. The admin account exists only if you set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the
environment (`.env` locally, the Render dashboard in production). The admin sees a control on the
match page to simulate extra balls (`POST /api/matches/:id/simulate`).

## Scripts

| Command                                   | What it does                                                          |
| ----------------------------------------- | --------------------------------------------------------------------- |
| `npm run dev` / `npm start`               | Server with reload / compiled server (serves `client/dist` if built). |
| `npm run build`                           | Compiles the server and builds the client.                            |
| `npm test`                                | Server (PGlite, no database needed) and client tests.                 |
| `npm run lint`                            | ESLint and Prettier check.                                            |
| `npm run migrate`                         | Applies `server/migrations/*.sql`, seeds the match and accounts.      |
| `npm run icons`                           | Regenerates the PNG app icons from `client/public/icon.svg`.          |
| `node scripts/fanout-test.mjs <base-url>` | Realtime check described below.                                       |

## Realtime test

```bash
node scripts/fanout-test.mjs https://your-app.onrender.com   # or http://localhost:3000
# options: --clients 50 --balls 10 --match demo
```

The script needs no secrets. It signs up a throwaway fan through the public API, opens 50
WebSocket fans, waits for 10 new balls and checks that every fan received every ball exactly once
and in order, with the receive time within 1 second of the ball's server timestamp. It then drops
all fans, waits for three more balls, reconnects each with `since=<last seq>` and checks that the
missed balls arrive in order with no gap or duplicate. It prints PASS/FAIL per check and exits 1 on
any failure. The latency uses the server's timestamp, so the machine running the script needs a
roughly correct clock. `npm test` runs the same script against an in-process server.

## API

All errors are `{ "error": { "code", "message" } }`.

| Endpoint                                        | Notes                                                                                                       |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                               | `{ "status": "ok" }`                                                                                        |
| `POST /api/auth/signup`, `POST /api/auth/login` | Return `{ token, user }`. Signup always creates a fan.                                                      |
| `GET /api/matches`                              | Matches with last seq and scoreboard.                                                                       |
| `GET /api/matches/:id/balls?since=`             | Balls after a seq, oldest first, at most 2000 per call.                                                     |
| `WS /ws?matchId=&since=`                        | Replays balls after `since`, then streams `{ "type": "ball", "seq", ... }` live.                            |
| `POST /api/matches/:id/predictions`             | `{ innings, over, bucket }`, bucket `0-5`, `6-10` or `11+`. Only the next over is open.                     |
| `GET /api/matches/:id/predictions/mine`         | The caller's predictions with points.                                                                       |
| `GET /api/matches/:id/leaderboard`              | Top 50 by points.                                                                                           |
| `POST /api/matches/:id/chat`                    | 5 messages per 10 s (429), abusive text 422, model outage 503 (fails closed).                               |
| `POST /api/matches/:id/ask`                     | `{ question }` returns `{ answer }`. No login needed. 5 per minute per fan, or per address when signed out. |
| `POST /api/matches/:id/simulate`                | Admin only.                                                                                                 |

## Feature status

Verified means how the feature was checked: **tests** are automated (`npm test`, PGlite and a stub model), **live run** means a real server, real Postgres 18 (embedded), headless Chromium at 390 px wide and, for G1, a real Redis 7.2.4, with a fake `api.groq.com` standing in for the model. **Unverified** means no check against the real service.

| ID    | Feature                                                                            | Status         | How it was verified                                                                                                                                        |
| ----- | ---------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1    | Sign up, log in, admin role from environment, role cannot be escalated at signup   | Done           | Tests and live run (browser sign up, sign out, log in, wrong password)                                                                                     |
| M2    | Sequenced balls, scoreboard, run rate, demo match that loops forever               | Done           | Tests and live run                                                                                                                                         |
| M3    | WebSocket fan-out and gap-free reconnect replay with `since`                       | Done           | Tests, and the 50-fan script against a live server (median 3 ms, max 5 ms, replay without gap or duplicate)                                                |
| M4    | Over predictions (10 / 3 / 0 points), live leaderboard                             | Done           | Tests and live run (prediction placed in the browser)                                                                                                      |
| M5    | Chat with rate limit and AI moderation that fails closed                           | Done           | Tests and live run with a fake model (message appears, abusive one shows the 422 text). Real Groq moderation is unverified                                 |
| M6    | AI commentary and innings summaries, Ask the match grounded in stored facts        | Done           | Tests, and live run with a fake model (anonymous and signed-in Ask). Real Groq output and quota behaviour are unverified                                   |
| M7    | Mobile-first UI and accessibility (labels, roles, tab keyboard navigation, alerts) | Done           | Tests and live run at 390 px: no horizontal scroll, arrow, Home and End keys move between tabs, loading, error and empty states                            |
| G1    | Hub scaled across two instances with Redis pub/sub, one leader                     | Done           | Live run: two servers on one real Redis and one Postgres, `fanout-test.mjs` against the follower passes 7 of 7, killing the leader hands over in about 4 s |
| G2    | Innings summary with 3 highlights, produced by the leader                          | Done           | Tests with a stub model. Real model output is unverified                                                                                                   |
| Bonus | Web Push wicket alerts (needs `VAPID_*`; in-app alerts otherwise)                  | Done           | Tests with a fake sender, and the real `web-push` library is exercised in a test. Delivery through a browser push service is unverified                    |
| Bonus | Installable PWA with the last scorecard offline                                    | Done           | Tests. Install prompt and offline use on a real device are unverified                                                                                      |
| Bonus | Voice input for Ask                                                                | Done           | Tests with a mocked speech API. Real microphone use is unverified                                                                                          |
| Ops   | Deploy on the Render free tier with an uptime ping                                 | Config written | Not deployed; you create the service (see [Deploy](#deploy))                                                                                               |

### Commentary budget

The demo plays one ball every 3 seconds, which is 20 balls a minute. Groq's free tier limits each
model separately (documented figures: 30 requests a minute for both default models, with token caps
of about 6,000 a minute for `llama-3.1-8b-instant` and 12,000 for `llama-3.3-70b-versatile`, plus
daily caps). Commentary runs on the small model with `LLM_BACKGROUND_PER_MINUTE=24`, which covers
every ball and leaves 4 calls a minute for innings summaries. Chat moderation and Ask run on the larger model with
`LLM_INTERACTIVE_PER_MINUTE=10`, which stays under the token cap. A ball whose model line fails or is over budget gets a
template line built from the same stored facts, so the feed is never blank and never waits for the model. A
429 from Groq is retried after its `Retry-After` delay when that is 3 seconds or less. Lowering `SIM_INTERVAL_MS`
below 2500 outruns the budget and some balls get template lines. These limits come from Groq's documentation. They
were not measured against the live API, because the development sandbox cannot reach it.

Model output is never trusted: see [ARCHITECTURE.md](ARCHITECTURE.md#how-the-ai-is-stopped-from-inventing-stats).

## What is not verified

The development sandbox reaches neither `api.groq.com` nor the Supabase pooler (its outbound proxy
refuses both), so these were never run against the real services:

- Groq: real commentary, moderation and Ask replies, and the actual `x-ratelimit-*` limits. The
  figures in [Commentary budget](#commentary-budget) come from Groq's documentation.
- Supabase: `npm run migrate` and the advisory-lock leader election through the session pooler. Both
  work against a local Postgres 18.
- The Render deployment, Web Push delivery through real browser push services (HTTPS required, and
  an installed PWA on iOS), and the PWA on a physical phone.

The checks that did run against real components are listed in [Feature status](#feature-status).

## Scaling (G1)

Set `REDIS_URL` on every instance (for example a free Upstash or Render Key Value URL) and each one
publishes balls and events to Redis and delivers what comes back. One instance at a time holds a
Postgres advisory lock and runs the simulator, commentary, summaries and scoring; the others take
over within about 5 seconds if it dies. The lock needs a session-mode connection, so on Supabase use
the session pooler on port 5432, not 6543. Rate limits and model budgets stay per instance, see
[ARCHITECTURE.md](ARCHITECTURE.md#two-instances). Check a cluster with
`node scripts/fanout-test.mjs http://<follower>:<port>`.

## Deploy

1. Push the repository to GitHub and create a Render Blueprint from `render.yaml` (free web service).
2. In the Render dashboard set `DATABASE_URL` (Supabase session pooler), `GROQ_API_KEY`, `ADMIN_EMAIL`
   and `ADMIN_PASSWORD`. `JWT_SECRET` is generated. `TRUST_PROXY` is already 1.
3. Optionally set the three `VAPID_*` variables for Web Push.
4. Point a free uptime pinger (for example UptimeRobot) at `/api/health` every 5 minutes so the free
   service does not sleep during a match.
5. Run `node scripts/fanout-test.mjs https://<your-service>.onrender.com` to check the live feed.
