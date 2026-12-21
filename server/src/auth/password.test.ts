import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password.js';
import { signToken, verifyToken } from './tokens.js';

describe('password hashing', () => {
  it('accepts the right password and rejects others', async () => {
    const stored = await hashPassword('correct horse');
    expect(await verifyPassword('correct horse', stored)).toBe(true);
    expect(await verifyPassword('wrong horse', stored)).toBe(false);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });

  it('rejects malformed stored values', async () => {
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
  });
});

describe('tokens', () => {
  const secret = 'unit-test-secret-1234';

  it('round-trips the user id', () => {
    expect(verifyToken(signToken('user-1', secret), secret)).toBe('user-1');
  });

  it('rejects a token signed with another secret and garbage', () => {
    expect(verifyToken(signToken('user-1', 'another-secret-value'), secret)).toBeNull();
    expect(verifyToken('garbage', secret)).toBeNull();
  });
});
