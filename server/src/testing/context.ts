import { PGlite } from '@electric-sql/pglite';
import type { AddressInfo } from 'node:net';
import { createServer, type Server } from 'node:http';
import { CommentaryService } from '../ai/commentary.js';
import { SummaryService } from '../ai/summary.js';
import { createApp } from '../app.js';
import type { Config } from '../config.js';
import type { Rng } from '../cricket/delivery.js';
import type { Db } from '../db.js';
import { MatchEngine } from '../engine.js';
import { runMigrations, seed } from '../migrate.js';
import { PredictionScorer } from '../predictions/scorer.js';
import { LocalBus } from '../realtime/bus.js';
import { Hub } from '../realtime/hub.js';
import { StubLlm } from './stubLlm.js';

export const ADMIN = { email: 'admin@test.local', password: 'admin-password-1' };

/** Deterministic pseudo-random numbers (mulberry32) so simulated matches are repeatable. */
export function seededRng(seed: number): Rng {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An in-process Postgres (PGlite) so tests never touch the real database. */
export async function createTestDb(): Promise<Db> {
  const pg = new PGlite();
  const db: Db = {
    query: async <T>(text: string, params?: unknown[]) => {
      const result = await pg.query<T>(text, params);
      return { rows: result.rows };
    },
    exec: async (sql) => {
      await pg.exec(sql);
    },
    close: () => pg.close(),
  };
  await runMigrations(db);
  return db;
}

export interface TestContext {
  db: Db;
  config: Config;
  bus: LocalBus;
  engine: MatchEngine;
  hub: Hub;
  /** The model behind every AI feature. Set `llm.handler` per test; it starts out unavailable. */
  llm: StubLlm;
  /** Resolves when commentary, summaries and prediction scoring for published balls have finished. */
  settle(): Promise<void>;
  server: Server;
  baseUrl: string;
  wsUrl: string;
  close(): Promise<void>;
}

export async function createTestContext(
  rngSeed = 1,
  overrides: Partial<Config> = {},
): Promise<TestContext> {
  const db = await createTestDb();
  const config: Config = {
    databaseUrl: 'unused',
    groqApiKey: 'unused',
    groqModel: 'unused',
    groqCommentaryModel: 'unused',
    llmBackgroundPerMinute: 0,
    llmInteractivePerMinute: 0,
    jwtSecret: 'test-secret-test-secret',
    adminEmail: ADMIN.email,
    adminPassword: ADMIN.password,
    port: 0,
    simIntervalMs: 1000,
    simulatorEnabled: false,
    trustProxy: 1,
    ...overrides,
  };
  await seed(db, config);
  const bus = new LocalBus();
  const engine = new MatchEngine(db, bus, seededRng(rngSeed));
  const hub = new Hub(db, bus);
  const llm = new StubLlm();
  const services = [
    new CommentaryService(db, bus, llm),
    new SummaryService(db, bus, llm),
    new PredictionScorer(db, bus),
  ];
  const server = createServer(createApp({ config, db, engine, bus, llm }));
  hub.attach(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    db,
    config,
    bus,
    engine,
    hub,
    llm,
    settle: async () => {
      await Promise.all(services.map((service) => service.idle()));
    },
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}`,
    async close() {
      await hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await bus.close();
      await db.close();
    },
  };
}
