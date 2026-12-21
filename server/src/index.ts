import { createServer } from 'node:http';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPgDb } from './db.js';
import { MatchEngine } from './engine.js';
import { runMigrations, seed } from './migrate.js';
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
const simulator = new Simulator(engine, 'demo', config.simIntervalMs);

const server = createServer(createApp({ config, db, engine }));
hub.attach(server);
server.listen(config.port, () => {
  console.log(`Krikbuzz Live listening on port ${config.port}`);
  if (config.simulatorEnabled) simulator.start();
});

async function shutdown(): Promise<void> {
  simulator.stop();
  await hub.close();
  server.close();
  await bus.close();
  await db.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
