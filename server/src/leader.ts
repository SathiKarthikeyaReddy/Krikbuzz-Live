import pg from 'pg';
import { pgConnectionOptions } from './db.js';

/** A held leadership claim. `lost` settles when it ends without `release` being called. */
export interface Lease {
  lost: Promise<void>;
  release(): Promise<void>;
}

/** Returns a lease if this process now leads, or undefined if another one does. */
export type Acquire = () => Promise<Lease | undefined>;

const POLL_MS = 5000;
/** Arbitrary key shared by every instance of this app. */
const ADVISORY_LOCK_KEY = 41_001;

/**
 * Picks one instance to run work that must happen once per cluster (the demo simulator, AI
 * commentary, scoring). Followers keep polling and take over when the leader's claim ends.
 */
export class Leadership {
  private lease?: Lease;
  private timer?: NodeJS.Timeout;
  private polling = false;

  constructor(
    private readonly acquire: Acquire,
    private readonly onElected: () => void,
    private readonly onDemoted: () => Promise<void>,
    private readonly pollMs = POLL_MS,
  ) {}

  start(): void {
    this.timer = setInterval(() => void this.poll(), this.pollMs);
    void this.poll();
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    const lease = this.lease;
    this.lease = undefined;
    if (!lease) return;
    await lease.release();
    await this.onDemoted();
  }

  private async poll(): Promise<void> {
    if (this.lease || this.polling) return;
    this.polling = true;
    try {
      const lease = await this.acquire();
      if (!lease) return;
      this.lease = lease;
      this.onElected();
      void lease.lost.then(async () => {
        if (this.lease !== lease) return;
        this.lease = undefined;
        await this.onDemoted();
      });
    } catch (err) {
      console.error('Leader election failed:', err);
    } finally {
      this.polling = false;
    }
  }
}

/**
 * Claims leadership with a Postgres session-level advisory lock held on a dedicated connection.
 * The lock disappears with the connection, so a crashed leader is replaced automatically.
 * It needs a session-mode connection (Supabase session pooler on port 5432), not transaction mode.
 */
export function advisoryLockAcquire(connectionString: string): Acquire {
  return async () => {
    const client = new pg.Client({
      ...pgConnectionOptions(connectionString),
      connectionTimeoutMillis: 10_000,
    });
    const lost = new Promise<void>((resolve) => client.once('end', resolve));
    client.on('error', (err) => console.error('Leader lock connection error:', err.message));
    try {
      await client.connect();
      const { rows } = await client.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [ADVISORY_LOCK_KEY],
      );
      if (rows[0]?.locked) return { lost, release: () => client.end() };
    } catch (err) {
      await client.end().catch(() => undefined);
      throw err;
    }
    await client.end();
    return undefined;
  };
}
