// Realtime check against any running Krikbuzz Live server, local or deployed:
//   node scripts/fanout-test.mjs https://your-app.onrender.com [--clients 50] [--balls 10] [--match demo]
//
// 1. Creates a throwaway fan through the public API (no secrets needed).
// 2. Opens many WebSocket fans and checks that every one receives every new ball in order,
//    within 1 second of the ball being stored (server timestamp to receive time).
// 3. Drops all fans, waits for more balls, reconnects with since=<last seq> and checks that
//    each fan is replayed exactly the missed balls, in order, with no gap and no duplicate.
// Exits 0 when everything passes and 1 otherwise. Needs Node 22 or newer (global WebSocket).
import { parseArgs } from 'node:util';

const MAX_LATENCY_MS = 1000;
const OPEN_TIMEOUT_MS = 20_000;
/** How long to wait for one new ball before giving up. The demo plays a ball every few seconds. */
const BALL_TIMEOUT_MS = 30_000;
const MISSED_BALLS = 3;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    clients: { type: 'string', default: '50' },
    balls: { type: 'string', default: '10' },
    match: { type: 'string', default: 'demo' },
  },
});
const baseUrl = (positionals[0] ?? 'http://localhost:3000').replace(/\/+$/, '');
const clientCount = Number(values.clients);
const ballCount = Number(values.balls);
const matchId = values.match;
if (
  !Number.isInteger(clientCount) ||
  clientCount < 1 ||
  !Number.isInteger(ballCount) ||
  ballCount < 1
) {
  console.error('--clients and --balls must be positive integers');
  process.exit(2);
}

const results = [];
function check(name, ok, detail = '') {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await res.json().catch(() => null);
  return { status: res.status, payload };
}

async function lastSeq() {
  const { payload } = await api('/api/matches');
  return payload.matches.find((m) => m.id === matchId)?.lastSeq ?? 0;
}

/** A fan connection that records every ball with the time it arrived. */
function openFan(since) {
  const url = `${baseUrl.replace(/^http/, 'ws')}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  const ws = new WebSocket(url);
  const fan = { ws, balls: [] };
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (message.type === 'ball')
      fan.balls.push({ seq: message.seq, createdAt: message.createdAt, at: Date.now() });
  });
  fan.opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true });
    ws.addEventListener('error', () => reject(new Error('WebSocket failed to open')), {
      once: true,
    });
  });
  return fan;
}

async function openFans(count, since) {
  const fans = Array.from({ length: count }, () => openFan(since));
  const timeout = sleep(OPEN_TIMEOUT_MS).then(() => {
    throw new Error(`fans did not connect within ${OPEN_TIMEOUT_MS} ms`);
  });
  await Promise.race([Promise.all(fans.map((fan) => fan.opened)), timeout]);
  return fans;
}

/** Resolves when every fan has received a ball with seq >= target, or rejects after the timeout. */
async function waitUntilAllHave(fans, target, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (!fans.every((fan) => fan.balls.some((b) => b.seq >= target))) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for seq ${target}`);
    await sleep(50);
  }
}

const isInOrderWithoutGaps = (balls, firstSeq) => balls.every((b, i) => b.seq === firstSeq + i);

async function main() {
  console.log(`Target ${baseUrl}, match ${matchId}, ${clientCount} fans, ${ballCount} balls\n`);

  const health = await api('/api/health');
  check('GET /api/health', health.status === 200 && health.payload?.status === 'ok');

  const email = `fanout-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const signup = await api('/api/auth/signup', {
    method: 'POST',
    body: { email, password, name: 'Fanout Test' },
  });
  const login = await api('/api/auth/login', { method: 'POST', body: { email, password } });
  check(
    'throwaway fan can sign up and log in',
    signup.status === 201 && login.status === 200 && !!login.payload?.token,
  );
  const mine = await api(`/api/matches/${matchId}/predictions/mine`, {
    token: login.payload?.token,
  });
  check('authenticated request works with the fan token', mine.status === 200);

  // Phase 1: live fan-out.
  const startSeq = await lastSeq();
  const fans = await openFans(clientCount, startSeq);
  check(`${clientCount} fans connected`, fans.length === clientCount);
  const finalSeq = startSeq + ballCount;
  await waitUntilAllHave(fans, finalSeq, ballCount * BALL_TIMEOUT_MS);
  await sleep(200); // let any duplicate or late frame show up

  const latencies = [];
  let incomplete = 0;
  for (const fan of fans) {
    const live = fan.balls.filter((b) => b.seq <= finalSeq);
    if (live.length !== ballCount || !isInOrderWithoutGaps(live, startSeq + 1)) incomplete++;
    for (const ball of live) latencies.push(ball.at - Date.parse(ball.createdAt));
  }
  latencies.sort((a, b) => a - b);
  const percentile = (p) =>
    latencies[Math.min(latencies.length - 1, Math.floor(p * latencies.length))];
  const max = latencies.at(-1);
  console.log(
    `latency over ${latencies.length} deliveries: median ${percentile(0.5)} ms, p95 ${percentile(0.95)} ms, max ${max} ms`,
  );
  check(
    `every fan got balls ${startSeq + 1}..${finalSeq} once, in order`,
    incomplete === 0,
    `${incomplete} fans incomplete`,
  );
  check(
    `every ball reached every fan within ${MAX_LATENCY_MS} ms`,
    max < MAX_LATENCY_MS,
    `max ${max} ms`,
  );

  // Phase 2: drop everyone, miss some balls, reconnect with since=<last seq seen>.
  const seen = fans.map((fan) => fan.balls.at(-1).seq);
  fans.forEach((fan) => fan.ws.close());
  await sleep(200);
  const missedTarget = (await lastSeq()) + MISSED_BALLS;
  while ((await lastSeq()) < missedTarget) await sleep(500);
  const target = await lastSeq();
  const returning = await Promise.all(seen.map((since) => openFans(1, since).then(([fan]) => fan)));
  await waitUntilAllHave(returning, target, BALL_TIMEOUT_MS);
  await sleep(200);

  const replayIncorrect = returning.filter((fan, i) => {
    const replayed = fan.balls.filter((b) => b.seq <= target);
    return (
      replayed.length === 0 ||
      !isInOrderWithoutGaps(replayed, seen[i] + 1) ||
      replayed[0].seq !== seen[i] + 1
    );
  }).length;
  check(
    `reconnect with since replays every missed ball in order, no gap or duplicate`,
    replayIncorrect === 0,
    `${replayIncorrect} fans wrong, replayed from seq ${seen[0] + 1} to ${target}`,
  );
  returning.forEach((fan) => fan.ws.close());
}

try {
  await main();
} catch (err) {
  check('run completed', false, err instanceof Error ? err.message : String(err));
}
const passed = results.every(Boolean);
console.log(
  `\n${passed ? 'PASSED' : 'FAILED'}: ${results.filter(Boolean).length}/${results.length} checks`,
);
process.exit(passed ? 0 : 1);
