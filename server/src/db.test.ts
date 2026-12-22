import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { pgConnectionOptions } from './db.js';

const POOLER = 'postgresql://postgres.abc:p%40ss@aws-0-eu.pooler.supabase.com:5432/postgres';

/** What node-postgres would actually use after merging the URL and the options. */
const effectiveSsl = (connectionString: string) =>
  new pg.Client(pgConnectionOptions(connectionString)).connectionParameters.ssl;

describe('pgConnectionOptions', () => {
  it('encrypts remote connections without verifying the pooler certificate chain', () => {
    expect(pgConnectionOptions(POOLER)).toEqual({
      connectionString: POOLER,
      ssl: { rejectUnauthorized: false },
    });
  });

  it('does not use TLS for a local database', () => {
    expect(pgConnectionOptions('postgresql://u:p@localhost:5432/db').ssl).toBe(false);
    expect(pgConnectionOptions('postgresql://u:p@127.0.0.1:5432/db').ssl).toBe(false);
  });

  it.each(['require', 'verify-full', 'prefer', 'disable', 'no-verify'])(
    'keeps a pasted sslmode=%s from overriding the ssl option',
    (mode) => {
      const url = `${POOLER}?sslmode=${mode}`;
      expect(pgConnectionOptions(url).connectionString).toBe(POOLER);
      expect(effectiveSsl(url)).toEqual({ rejectUnauthorized: false });
    },
  );

  it('keeps the other query parameters and the encoded password', () => {
    const { connectionString } = pgConnectionOptions(
      `${POOLER}?sslmode=require&application_name=kb`,
    );
    expect(connectionString).toBe(`${POOLER}?application_name=kb`);
  });
});
