import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './auth/password.js';
import { ensureFan, upsertAdmin } from './auth/users.js';
import { loadConfig, type Config } from './config.js';
import { createPgDb, type Db } from './db.js';

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

export const DEMO_MATCH = {
  id: 'demo',
  title: 'Krikbuzz Demo T5: Mumbai Mavericks vs Chennai Chargers',
  teamA: 'Mumbai Mavericks',
  teamB: 'Chennai Chargers',
  oversPerInnings: 5,
};

/** Public demo accounts for trying the app. They are fans, so they hold no special rights. */
export const DEMO_FANS = [
  { email: 'asha@krikbuzz.live', name: 'Asha (demo)', password: 'demo-fan-1' },
  { email: 'bilal@krikbuzz.live', name: 'Bilal (demo)', password: 'demo-fan-2' },
];

/** Applies every migrations/*.sql file that has not run yet, in name order. */
export async function runMigrations(db: Db, dir = MIGRATIONS_DIR): Promise<string[]> {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
  const applied = new Set(
    (await db.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map(
      (r) => r.name,
    ),
  );
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const ran: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    await db.exec(await readFile(`${dir}${file}`, 'utf8'));
    await db.query('INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING', [
      file,
    ]);
    ran.push(file);
  }
  return ran;
}

/** Creates the demo match, the demo fans and the admin account. Safe to run on every start. */
export async function seed(
  db: Db,
  config: Pick<Config, 'adminEmail' | 'adminPassword'>,
): Promise<void> {
  await db.query(
    `INSERT INTO matches (id, title, team_a, team_b, overs_per_innings) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (id) DO NOTHING`,
    [
      DEMO_MATCH.id,
      DEMO_MATCH.title,
      DEMO_MATCH.teamA,
      DEMO_MATCH.teamB,
      DEMO_MATCH.oversPerInnings,
    ],
  );
  for (const fan of DEMO_FANS) {
    await ensureFan(db, {
      email: fan.email,
      name: fan.name,
      passwordHash: await hashPassword(fan.password),
    });
  }
  if (config.adminEmail && config.adminPassword) {
    await upsertAdmin(db, {
      email: config.adminEmail.toLowerCase(),
      passwordHash: await hashPassword(config.adminPassword),
    });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = loadConfig();
  const db = createPgDb(config.databaseUrl);
  try {
    const ran = await runMigrations(db);
    await seed(db, config);
    console.log(ran.length ? `Applied: ${ran.join(', ')}` : 'Database is up to date');
  } finally {
    await db.close();
  }
}
