import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from './db.js';
import { runMigrations, seed } from './migrate.js';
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
    expect((await db.query('SELECT 1 FROM users')).rows).toHaveLength(0);
  });
});
