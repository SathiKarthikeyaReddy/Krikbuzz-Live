import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { CommentaryService } from './ai/commentary.js';
import { SummaryService } from './ai/summary.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPgDb } from './db.js';
import { MatchEngine } from './engine.js';
import { runMigrations, seed } from './migrate.js';
import { GroqLlm } from './llm/groq.js';
import { LimitedLlm } from './llm/limited.js';
import { PredictionScorer } from './predictions/scorer.js';
import { PushService, webPushSender } from './push/pushService.js';
import { Leadership, advisoryLockAcquire } from './leader.js';
import { LocalBus } from './realtime/bus.js';
import { RedisBus } from './realtime/redisBus.js';
import { Hub } from './realtime/hub.js';
import { Simulator } from './simulator.js';

const config = loadConfig();
const db = createPgDb(config.databaseUrl);
await runMigrations(db);
await seed(db, config);

const bus = config.redisUrl ? await RedisBus.connect(config.redisUrl) : new LocalBus();
const engine = new MatchEngine(db, bus);
const hub = new Hub(db, bus);

// Groq's free-tier limits apply per model, so commentary (small model) and chat moderation and Q&A
// (larger model) each get their own budget and cannot starve one another.
const backgroundLlm = new LimitedLlm(
  new GroqLlm(config.groqApiKey, config.groqCommentaryModel),
  config.llmBackgroundPerMinute,
  2,
);
const interactiveLlm = new LimitedLlm(
  new GroqLlm(config.groqApiKey, config.groqModel),
  config.llmInteractivePerMinute,
  4,
);
const simulator = new Simulator(engine, 'demo', config.simIntervalMs);

// Every instance serves fans, but the simulator and the AI and scoring services run on one
// instance at a time. They listen to the shared bus, so balls from any instance reach them.
let backgroundServices: Array<{ stop(): Promise<void> }> = [];
const leadership = new Leadership(
  advisoryLockAcquire(config.databaseUrl),
  () => {
    console.log('This instance is the leader');
    backgroundServices = [
      new CommentaryService(db, bus, backgroundLlm),
      new SummaryService(db, bus, backgroundLlm),
      new PredictionScorer(db, bus),
    ];
    if (config.vapid)
      backgroundServices.push(new PushService(db, bus, webPushSender(config.vapid)));
    if (config.simulatorEnabled) simulator.start();
  },
  async () => {
    simulator.stop();
    await Promise.all(backgroundServices.map((service) => service.stop()));
    backgroundServices = [];
  },
);

// The built client sits next to the server in the repo; it is absent while developing with Vite.
const clientDir = fileURLToPath(new URL('../../client/dist', import.meta.url));
const server = createServer(
  createApp({
    config,
    db,
    engine,
    bus,
    llm: interactiveLlm,
    clientDir: existsSync(clientDir) ? clientDir : undefined,
  }),
);
hub.attach(server);
server.listen(config.port, () => {
  console.log(`Krikbuzz Live listening on port ${config.port}`);
  leadership.start();
});

async function shutdown(): Promise<void> {
  await leadership.stop();
  await hub.close();
  server.close();
  await bus.close();
  await db.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
