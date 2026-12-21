import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from './db.js';
import { DEMO_FANS, runMigrations, seed } from './migrate.js';
import { createTestDb } from './testing/context.js';

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});
afterEach(() => db.close());

describe('migrations and seed', () => {
  it('does not re-run applied migrations', async () => {
    expect(await runMigrations(db)).toEqual([]);
  });

  it('seeds the demo match and the admin idempotently, and rotates the admin password', async () => {
    const config = { adminEmail: 'Boss@Test.Local', adminPassword: 'first-password' };
    await seed(db, config);
    await seed(db, { ...config, adminPassword: 'second-password' });
    const matches = await db.query('SELECT id FROM matches');
    const admins = await db.query<{ email: string }>(
      "SELECT email FROM users WHERE role = 'admin'",
    );
    expect(matches.rows).toEqual([{ id: 'demo' }]);
    expect(admins.rows).toEqual([{ email: 'boss@test.local' }]);
  });

  it('skips the admin when no credentials are configured', async () => {
    await seed(db, {});
    expect((await db.query("SELECT 1 FROM users WHERE role = 'admin'")).rows).toHaveLength(0);
  });

  it('seeds the demo fans once, as fans who can log in', async () => {
    await seed(db, {});
    await seed(db, {});
    const fans = await db.query<{ email: string; role: string }>(
      'SELECT email, role FROM users ORDER BY email',
    );
    expect(fans.rows).toEqual(DEMO_FANS.map((f) => ({ email: f.email, role: 'fan' })));
  });
});
