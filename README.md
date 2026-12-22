# Krikbuzz Live

A real-time cricket match centre. Fans follow a ball-by-ball feed over WebSocket, predict the runs
in the next over, chat, and ask an AI questions that it answers only from the scorecard.
A demo match (`demo`, five overs an innings) is simulated forever so there is always something live.

- Server: Node 22+, TypeScript, Express 5, `ws`, Postgres (Supabase), Gemini (free tier).
- Client: React 19, Vite, installable PWA (see [client/README.md](client/README.md)).
- One Render web service hosts the API, the WebSocket and the built client on a single origin.
- How it works, the data model and what breaks at 100,000 fans: [ARCHITECTURE.md](ARCHITECTURE.md).

## Setup

You need Node 22 or newer, a Postgres database and a Gemini API key. Supabase and Google AI Studio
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

| Variable                     | Required | Meaning                                                                                                                      |
| ---------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`               | yes      | Postgres URL. On Supabase use the **session pooler** (port 5432); the leader lock needs a session-mode connection.           |
| `GEMINI_API_KEY`             | yes      | Key from <https://aistudio.google.com/apikey>.                                                                               |
| `JWT_SECRET`                 | yes      | At least 16 random characters, signs login tokens (`openssl rand -hex 32`).                                                  |
| `ADMIN_EMAIL`                | no       | Together with `ADMIN_PASSWORD`, creates or resets the admin account on every start. Without both there is no admin.          |
| `ADMIN_PASSWORD`             | no       | At least 8 characters. Choose your own; nothing in the repository is an admin password.                                      |
| `GEMINI_MODEL`               | no       | Default `gemini-3.1-flash-lite`.                                                                                             |
| `LLM_BACKGROUND_PER_MINUTE`  | no       | Model calls per minute for commentary and summaries. Default 6.                                                              |
| `LLM_INTERACTIVE_PER_MINUTE` | no       | Model calls per minute for chat moderation and Ask the match. Default 8.                                                     |
| `PORT`                       | no       | Default 3000.                                                                                                                |
| `SIM_INTERVAL_MS`            | no       | Milliseconds between simulated balls. Default 2000.                                                                          |
| `SIMULATOR`                  | no       | `off` stops the demo simulator.                                                                                              |
| `REDIS_URL`                  | no       | Shares the WebSocket fan-out between instances. Empty means one instance and an in-process bus (see [Scaling](#scaling-g1)). |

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

| Endpoint                                        | Notes                                                                                   |
| ----------------------------------------------- | --------------------------------------------------------------------------------------- |
| `GET /api/health`                               | `{ "status": "ok" }`                                                                    |
| `POST /api/auth/signup`, `POST /api/auth/login` | Return `{ token, user }`. Signup always creates a fan.                                  |
| `GET /api/matches`                              | Matches with last seq and scoreboard.                                                   |
| `GET /api/matches/:id/balls?since=`             | Balls after a seq, oldest first, at most 2000 per call.                                 |
| `WS /ws?matchId=&since=`                        | Replays balls after `since`, then streams `{ "type": "ball", "seq", ... }` live.        |
| `POST /api/matches/:id/predictions`             | `{ innings, over, bucket }`, bucket `0-5`, `6-10` or `11+`. Only the next over is open. |
| `GET /api/matches/:id/predictions/mine`         | The caller's predictions with points.                                                   |
| `GET /api/matches/:id/leaderboard`              | Top 50 by points.                                                                       |
| `POST /api/matches/:id/chat`                    | 5 messages per 10 s (429), abusive text 422, model outage 503 (fails closed).           |
| `POST /api/matches/:id/ask`                     | `{ question }` returns `{ answer }`. 5 per minute per fan.                              |
| `POST /api/matches/:id/simulate`                | Admin only.                                                                             |

## Feature status

| Feature                                                                     | Status                                                       |
| --------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Ball-by-ball feed over WebSocket, gap-free reconnect replay with `since`    | Done, tested                                                 |
| Scoreboard, run rate, demo match that loops forever                         | Done, tested                                                 |
| Sign up, log in, admin role from environment                                | Done, tested                                                 |
| Over predictions, scoring (10 / 3 / 0), live leaderboard                    | Done, tested                                                 |
| Live chat, rate limit, AI moderation that fails closed                      | Done, tested with a stub model                               |
| AI commentary and innings summaries, grounded in stored facts               | Done, tested with a stub model                               |
| Ask the match (text and browser voice input), answers only from facts       | Done, tested with a stub model                               |
| Mobile-first client, installable PWA, offline last scorecard, wicket alerts | Done; wicket alerts only while the app is open (no Web Push) |
| G1: hub scaled across 2 instances with Redis pub/sub                        | Done; proven with a Redis-protocol test server, see below    |
| Deploy on Render free tier with uptime ping                                 | Config written; you create the service (see Deploy)          |

### Commentary budget

The demo plays one ball every 2 seconds, which is 30 balls a minute. The free Gemini tier allows
about 15 requests a minute, so commentary gets `LLM_BACKGROUND_PER_MINUTE=6` and chat moderation and
Ask get `LLM_INTERACTIVE_PER_MINUTE=8`. At that budget about one ball in five gets a model-written
line. Every other ball gets a template line built from the same stored facts, so the feed is never
blank and never waits for the model. Raising the budgets or `SIM_INTERVAL_MS` shifts that ratio.

## Deploy (Render free tier)

1. Push the repository to GitHub (public) and in Render choose **New > Blueprint**; it reads `render.yaml`.
2. Set the variables Render asks for: `DATABASE_URL` (Supabase session pooler), `GEMINI_API_KEY`,
   `ADMIN_EMAIL`, `ADMIN_PASSWORD`. `JWT_SECRET` is generated. Leave `REDIS_URL` empty.
3. After the first deploy open the service URL and run `node scripts/fanout-test.mjs <url>`.
4. **Keep it awake.** A free web service sleeps after 15 minutes without traffic, which would stop
   the simulator. Create a free monitor (UptimeRobot or cron-job.org) that requests
   `GET https://<service>.onrender.com/api/health` every 5 minutes. One always-on free service uses
   about 744 of the 750 free instance hours in a 31-day month, so run only one service in the account.
5. Rotate any key that was ever shared outside the Render dashboard (database password, Gemini key).

### Scaling (G1)

With `REDIS_URL` set, every instance publishes balls and live events to Redis pub/sub and fans out
what it receives, so a fan connected to instance B sees a ball stored by instance A. Sequence numbers
stay unique because `(match_id, seq)` is the primary key; an instance that loses a race recomputes
the seq. The simulator, commentary, summaries and scoring run on one instance only, chosen with a
Postgres advisory lock, and another instance takes over if the leader dies.

Without `REDIS_URL` the app uses an in-process bus and works as a single instance. For Redis on the
free tier use Render Key Value (free plan) or Upstash (free plan, `rediss://` URL). Redis is
optional and is not needed for the live link. The free Render plan runs one instance, so the
two-instance setup is verified by test, not by the live deployment.

Run the two-instance proof with `npm test -w server -- redisBus`: two hubs share one database and a
Redis-protocol server, a ball stored through instance A reaches a fan connected to instance B.

## AI usage log

| Where                | Tool                             | Use                                                                                         |
| -------------------- | -------------------------------- | ------------------------------------------------------------------------------------------- |
| Building the project | Kiro coding agent (Claude)       | Planned and wrote the code, tests and docs in this repository, reviewed by the author.      |
| Commentary           | Gemini (`gemini-3.1-flash-lite`) | One line per ball from a facts JSON; checked by `isGrounded`, otherwise a template line.    |
| Innings summaries    | Gemini                           | Summary and three highlights from stored innings facts, checked the same way.               |
| Ask the match        | Gemini                           | Answers from the facts JSON only; ungrounded or unanswerable questions get a fixed refusal. |
| Chat moderation      | Gemini, after a local blocklist  | Abusive or not; if the model is down the message is rejected with 503.                      |

Model output is never trusted: see [ARCHITECTURE.md](ARCHITECTURE.md#how-the-ai-is-stopped-from-inventing-stats).

## What is not verified

The development sandbox could not reach Supabase or Gemini and had no real Redis or browser. Tests
use an in-process Postgres (PGlite), a stub model and a small Redis-protocol test server. Not yet
run against the real services: Supabase connection and the advisory lock, live Gemini calls,
real Redis, the Render deployment, and a browser session of the UI.
