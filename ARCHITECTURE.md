# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Clients
    F1[Fan browser / PWA]
    F2[Fan browser / PWA]
  end
  subgraph "Instance A (leader)"
    HA[HTTP API + WS hub]
    SIM[Simulator]
    AI[Commentary, summaries, scoring]
  end
  subgraph "Instance B"
    HB[HTTP API + WS hub]
  end
  PG[(Postgres / Supabase)]
  R[(Redis pub/sub)]
  G[Groq]

  F1 <-- REST + WS --> HA
  F2 <-- REST + WS --> HB
  SIM -- insert ball --> PG
  SIM -- publish ball --> R
  R -- ball, events --> HA
  R -- ball, events --> HB
  AI -- read facts, write commentary --> PG
  AI -- publish events --> R
  AI <-- budgeted calls --> G
  HA & HB -- chat, ask --> G
  HA & HB -- replay since seq --> PG
```

One Node process serves the REST API, the WebSocket hub and the built React client. Every ball is
written to Postgres first and published second. The hub sits behind a `LiveBus` interface:
`LocalBus` is in-process, `RedisBus` shares the stream between instances when `REDIS_URL` is set.
The hub, the AI services and the simulator know only the interface.

Code map: `server/src/engine.ts` (creates balls), `realtime/` (bus, hub, per-fan `Subscriber`),
`ai/` (commentary, summaries, ask, grounding), `routes/`, `leader.ts` (leader election),
`client/src/useMatchSocket.ts` and `matchState.ts` (reconnect and dedupe).

## Data model

| Table               | Key                                         | Notes                                                                                                         |
| ------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `users`             | `id` uuid, `email` unique                   | scrypt password hash, `role` is `fan` or `admin`.                                                             |
| `matches`           | `id` text                                   | Teams and overs per innings.                                                                                  |
| `balls`             | `(match_id, seq)`                           | One row per delivery. Stores runs, extras, wicket, batter, bowler, commentary and the running innings totals. |
| `predictions`       | `(user_id, match_id, innings, over)` unique | Bucket `0-5`, `6-10` or `11+`, and `points` once scored.                                                      |
| `chat_messages`     | `id` bigserial                              | Only messages that passed moderation are stored.                                                              |
| `innings_summaries` | `(match_id, innings)`                       | AI summary and highlights, written once per finished innings.                                                 |
| `schema_migrations` | `name`                                      | Applied SQL files from `server/migrations/`.                                                                  |

`seq` is a per-match counter that starts at 1 and has no gaps. It is the only ordering clients need.
Because the primary key is `(match_id, seq)`, two instances can never store the same seq: the one
that loses the race gets a unique violation and recomputes the next seq from the new last ball.
Running totals are stored on each ball, so the scoreboard needs no aggregation.

## Realtime: replay, live, and the hand-off

A fan connects to `/ws?matchId=demo&since=<last seq it holds>`. The hub then:

1. Adds the fan's `Subscriber` to the match room first, so live balls are buffered from this moment.
2. Reads balls with `seq > since` from Postgres in pages of 500 and sends them in order.
3. When a page comes back short, merges the buffered live balls (dropping anything already sent),
   sends them in order and switches to live.
4. In live mode, a ball whose seq is exactly `last + 1` is sent at once. A lower seq is dropped as a
   duplicate. A higher one means a ball was missed (a Redis message lost, for example), so the
   subscriber buffers it and catches up from Postgres again.

So a fan that reconnects after a signal drop, a sleeping phone or a deploy gets every missed ball
exactly once and in order, whether it missed one ball or one thousand. The client keeps the last
seq it holds, reconnects with exponential backoff and jitter, and drops any seq it already has.
`scripts/fanout-test.mjs` checks this end to end against a running server.

Pub/sub is best effort and Postgres is the source of truth, which is why a lost message costs
nothing but a short catch-up. Events that have no seq (chat, leaderboard, commentary, summaries)
are not replayed; a client reloads them over REST when it connects.

### Two instances

Each instance publishes to Redis and delivers only what comes back, so local and remote fans get
the same stream in the same path. Work that must happen once (the simulator, commentary, summaries,
prediction scoring) runs on the instance that holds a Postgres session advisory lock on a dedicated
connection. Followers poll every 5 seconds and take over when the lock frees up, which happens
automatically if the leader crashes because the lock dies with its connection. Those services listen
to the shared bus, so balls stored by any instance, including an admin's `simulate` call on a
follower, are commented on and scored.

Everything read from Redis is validated before it reaches a fan: a malformed ball or event is
dropped and logged instead of being cast to a type and forwarded.

Rate limits for chat, Ask and sign-in, and the model call budgets, are held in memory per instance.
With two instances a fan can send twice the chat limit, and the interactive model calls double:
10 on each instance is 20 a minute, still under the 30 a minute Groq's free tier allows for the
larger model, though the token cap (about 12,000 a minute) gets closer. Size
`LLM_INTERACTIVE_PER_MINUTE` per instance accordingly. Commentary calls run on the leader only, so
they are not multiplied. Sharing the counters through Redis is the fix if a deployment needs exact limits.

Commentary and summaries are produced only by the leader from bus events. Balls stored while no
instance holds the lock get no commentary line, and nothing backfills them after the next election.

## How a reconnecting fan gets missed balls

Described above: `since=<last seq>`, database replay, then a buffered hand-off to live. The server
keeps no per-fan state between connections. The REST endpoint `GET /api/matches/:id/balls?since=`
does the same for clients that cannot hold a socket, with a cap of 2000 balls per call.

## How the AI is stopped from inventing stats

The model is never asked to know cricket. It is given a facts JSON computed from the stored balls
(`ai/facts.ts`) and nothing else, and its output is checked in code before anyone sees it.

- **Facts only.** Prompts say to use only the JSON and to treat the user's question as untrusted
  data. Questions are sent as a JSON string, not as instructions.
- **Number check.** `ai/grounding.ts` collects every number in the facts and rejects any output that
  contains a number not in that set, or a number written as a word ("thirty").
- **Fallbacks.** A rejected commentary line is replaced by a template built from the same ball. A
  rejected summary falls back to a template summary. A rejected or unanswerable Ask answer becomes
  the fixed text "I can't answer that from this match's data."
- **Scope.** The model must set `answerable: false` for anything the facts do not cover, such as
  other matches or players' careers.
- **Budgets.** Calls are capped per minute and per concurrency (`LimitedLlm`). Over budget fails at
  once instead of queueing, so commentary degrades to templates and never delays the live feed.
  Commentary and summaries use a separate budget from moderation and Ask, so a busy feed cannot
  starve chat.
- **Moderation fails closed.** A local blocklist runs first. Anything else goes to the model. If the
  model is down or over budget the message is **not posted** and the API answers 503. A message is
  never allowed because moderation was unavailable. The cost is that the interactive budget
  (default 10 calls a minute, shared by every fan and Ask) bounds how many non-blocklisted chat
  messages are accepted; past it chat answers 503 until the window moves. This is a deliberate
  trade-off for abuse safety on a free quota. Raise `LLM_INTERACTIVE_PER_MINUTE` on a paid key.
- **Ask needs no login.** Anyone can ask, so the limit of 5 a minute is keyed by user when signed in
  and by client address when not. That address comes from `X-Forwarded-For` through the configured
  `TRUST_PROXY` hop count; a wrong value lets clients spoof their address or share one bucket.
- **Sign-in is throttled.** Signup and login allow 30 attempts a minute per client address, since
  each runs scrypt. Login hashes a dummy value for unknown emails so timing does not reveal whether
  an account exists. The client address comes from `X-Forwarded-For` through `TRUST_PROXY` proxy hops (default 1).
- **Push subscriptions are restricted to browser push hosts.** The server POSTs to each stored
  endpoint, and `/api/push/subscribe` needs no login, so it accepts only https URLs on the Google,
  Mozilla, Apple and Windows push services. Any other host would be a request-forgery route into
  internal addresses.

The check catches invented numbers, not every false sentence: a sentence that attaches a real
number to the wrong player can pass. Facts are kept small and explicit to make that unlikely, and
this limit is accepted.

## Trade-offs

| Decision                                            | Why                                                                    | Cost                                                                                          |
| --------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Store, then publish                                 | A fan can always recover from Postgres; no ball exists only in memory. | One database write per ball sits on the path to fans (about one per 3 seconds).               |
| Redis pub/sub, not streams                          | Free tiers support it, and replay already comes from Postgres.         | A lost message triggers a catch-up query. Fine for gaps, not a delivery guarantee on its own. |
| Advisory lock for leader election                   | Needs nothing beyond the database; works with or without Redis.        | Needs a session-mode connection. Transaction poolers (port 6543) would break it.              |
| Facts JSON plus number check instead of fine-tuning | Cheap, testable, works with a free model.                              | Does not verify every claim, only numbers.                                                    |
| Template fallbacks                                  | The feed never waits on the model and never goes blank.                | On the free tier most balls get template lines (see the budget in the README).                |
| In-memory rate limits and model budgets             | No extra service.                                                      | Limits and quotas are per instance (see above).                                               |
| Client is part of the server deploy                 | One free service, one origin, no CORS.                                 | Static files are served by Node, not a CDN.                                                   |
| Optional Web Push for wicket alerts                 | Browser push services are free; only a VAPID key pair is needed.       | Without `VAPID_*` alerts fire only while the app is open. Subscriptions live in Postgres.     |
| Simulated match                                     | Always live for reviewers, repeatable tests.                           | Not real match data.                                                                          |

## What breaks first at 100,000 fans

Ordered by how soon each limit is reached, assuming one match and everyone connected at once. These
are estimates from the design, not measurements; only the 50-fan test has been run.

1. **The model budget, long before 100,000.** Every chat message needs a moderation call and the
   free budget is 8 calls a minute. Beyond a handful of active chatters most messages get 503
   (fail closed, so chat stays safe but is mostly unavailable). Ask is capped the same way.
   Fixes: moderate with the local blocklist and a paid model tier, batch several messages in one
   call, sample or pre-moderate by user reputation, and answer repeated Ask questions from a cache
   keyed by question and last seq.
2. **Reconnect storms hit Postgres.** A deploy or network blip makes everyone reconnect with
   `since=` at once, and each catch-up is a query on a pool of 5 connections. Fix: keep the last few
   hundred balls per match in memory (a ring buffer filled from the bus) and serve replay from it,
   falling back to Postgres only for older gaps. Add jittered backoff (the client already does) and
   admission control on the upgrade endpoint.
3. **One process cannot hold and feed 100,000 sockets.** Each ball is serialised once per instance
   (`toFrame` builds one string shared by every fan), but the loop then writes to every socket, which
   costs one system call per fan per ball. Memory per socket and heartbeat pings also add up. Fix:
   run N instances behind a load balancer (the Redis bus already supports this), about 5,000 to
   10,000 fans per instance, and put sticky routing or nothing at all in front, since the server keeps
   no per-fan state.
4. **Slow clients.** A fan that cannot keep up would make buffers grow. The hub already terminates a
   socket with more than 1 MB buffered; it reconnects and replays. At scale add a smaller limit and
   send only the latest scoreboard to slow connections.
5. **Redis fan-out.** Every ball goes to every instance, which is cheap for balls (one message every
   3 seconds) but chat at 100,000 fans does not fit one channel. Fix: shard channels by match, and
   rate-limit or sample chat so a room shows a readable stream instead of every message.
6. **Database writes.** Ball writes are one row per 3 seconds per match, which is not a limit.
   Chat inserts, predictions and scoring are: scoring runs one query per ball and a leaderboard
   push to every fan. Fix: score once per over, cache the leaderboard and push it at most every few
   seconds, and write chat through a queue.
7. **LLM rate limits for commentary.** One call per ball per match is cheap once; the cost grows
   with matches, not fans. Shard by match, with a model quota per match.
8. **Edge delivery.** Static assets belong on a CDN, and `GET /api/matches` and `/balls` responses
   are the same for every fan, so a short cache (1 to 2 seconds) at the edge absorbs most REST load.

Across all of these, matches are independent, so the scaling plan is to **shard by match**: each
match gets its own channel, leader and set of instances, and nothing is shared except the database.

## Testing

`npm test` runs the server tests against an in-process Postgres (PGlite) with a stub model, plus the
client tests. They cover the contract of each endpoint, replay and hand-off, grounding, moderation,
rate limits, the two-instance Redis path, leader election logic, and the 50-fan script. The advisory
lock against real Postgres and Redis against a real server are not covered by automated tests. They
were checked by hand once: two server instances on one embedded Postgres 18 and a real Redis 7.2.4,
the 50-fan script against the follower, and a leader killed to confirm the hand-over. Groq and
Supabase were not reachable from the development sandbox (see "What is not verified" in the README).
