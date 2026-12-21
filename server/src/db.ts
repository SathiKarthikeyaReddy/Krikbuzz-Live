import pg from 'pg';

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** Runs one or more statements without parameters (used by migrations). */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

/** Connection settings shared by the pool and the leader lock connection. */
export function pgConnectionOptions(connectionString: string) {
  const host = new URL(connectionString).hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  // Supabase poolers terminate TLS with a certificate chain Node does not trust by default.
  return { connectionString, ssl: isLocal ? false : { rejectUnauthorized: false } };
}

export function createPgDb(connectionString: string): Db {
  const pool = new pg.Pool({ ...pgConnectionOptions(connectionString), max: 5 });
  pool.on('error', (err) => console.error('Postgres pool error:', err.message));
  return {
    query: async <T>(text: string, params?: unknown[]) => {
      const result = await pool.query(text, params);
      return { rows: result.rows as T[] };
    },
    exec: async (sql) => {
      await pool.query(sql);
    },
    close: () => pool.end(),
  };
}
