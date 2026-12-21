import type { Db } from '../db.js';

export type Role = 'fan' | 'admin';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
}

interface UserRow extends User {
  password_hash: string;
}

export async function createUser(
  db: Db,
  input: { email: string; name: string; passwordHash: string; role?: Role },
): Promise<User> {
  const { rows } = await db.query<User>(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4)
     RETURNING id, email, name, role`,
    [input.email, input.name, input.passwordHash, input.role ?? 'fan'],
  );
  return rows[0]!;
}

export async function findUserWithHash(
  db: Db,
  email: string,
): Promise<(User & { passwordHash: string }) | null> {
  const { rows } = await db.query<UserRow>(
    'SELECT id, email, name, role, password_hash FROM users WHERE email = $1',
    [email],
  );
  const row = rows[0];
  return row
    ? {
        id: row.id,
        email: row.email,
        name: row.name,
        role: row.role,
        passwordHash: row.password_hash,
      }
    : null;
}

export async function findUserById(db: Db, id: string): Promise<User | null> {
  const { rows } = await db.query<User>('SELECT id, email, name, role FROM users WHERE id = $1', [
    id,
  ]);
  return rows[0] ?? null;
}

/** Creates the admin, or resets the role and password of an existing account with that email. */
export async function upsertAdmin(
  db: Db,
  input: { email: string; passwordHash: string },
): Promise<void> {
  await db.query(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1, 'Admin', $2, 'admin')
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin'`,
    [input.email, input.passwordHash],
  );
}

/** Creates a fan account if the email is free. An existing account is left untouched. */
export async function ensureFan(
  db: Db,
  input: { email: string; name: string; passwordHash: string },
): Promise<void> {
  await db.query(
    `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING`,
    [input.email, input.name, input.passwordHash],
  );
}
