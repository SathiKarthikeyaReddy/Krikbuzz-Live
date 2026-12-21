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
import { GeminiLlm } from './llm/gemini.js';
import { LimitedLlm } from './llm/limited.js';
import { PredictionScorer } from './predictions/scorer.js';
import { LocalBus } from './realtime/bus.js';
import { Hub } from './realtime/hub.js';
import { Simulator } from './simulator.js';

const config = loadConfig();
const db = createPgDb(config.databaseUrl);
await runMigrations(db);
await seed(db, config);

const bus = new LocalBus();
const engine = new MatchEngine(db, bus);
const hub = new Hub(db, bus);

// Two budgets keep the free tier's quota shared fairly: live commentary cannot starve chat and Q&A.
const gemini = new GeminiLlm(config.geminiApiKey, config.geminiModel);
const backgroundLlm = new LimitedLlm(gemini, config.llmBackgroundPerMinute, 2);
const interactiveLlm = new LimitedLlm(gemini, config.llmInteractivePerMinute, 4);
const commentary = new CommentaryService(db, bus, backgroundLlm);
const summaries = new SummaryService(db, bus, backgroundLlm);
const scorer = new PredictionScorer(db, bus);
const simulator = new Simulator(engine, 'demo', config.simIntervalMs);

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
  if (config.simulatorEnabled) simulator.start();
});

async function shutdown(): Promise<void> {
  simulator.stop();
  await hub.close();
  server.close();
  await Promise.all([commentary.idle(), summaries.idle(), scorer.idle()]);
  await bus.close();
  await db.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
