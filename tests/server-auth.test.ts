import { describe, expect, it } from 'vitest';
import { hashPassword, signToken, verifyPassword, verifyToken } from '../server/src/auth.ts';
import { normalizeConnectionString } from '../server/src/db.ts';

const SECRET = 'unit-test-secret-0123456789';

describe('password hashing', () => {
  it('verifies the right password and rejects a wrong one', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(hash).not.toContain('correct horse battery');
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
    expect(await verifyPassword('wrong password', hash)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });

  it('produces a different salt each time', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });
});

describe('HMAC tokens', () => {
  const user = { id: 'u1', email: 'a@b.c', role: 'admin' };

  it('round-trips a valid token', () => {
    const token = signToken(user, SECRET, 3600);
    const payload = verifyToken(token, SECRET);
    expect(payload).toMatchObject({ sub: 'u1', email: 'a@b.c', role: 'admin' });
    expect(payload!.exp).toBeGreaterThan(Date.now() / 1000);
  });

  it('rejects tampered, malformed, expired and wrongly-signed tokens', () => {
    const token = signToken(user, SECRET, 3600);
    const [body, sig] = token.split('.');
    expect(verifyToken(`${body}x.${sig}`, SECRET)).toBeNull();
    expect(verifyToken(`${body}.${sig.slice(0, -2)}AA`, SECRET)).toBeNull();
    expect(verifyToken(token, 'another-secret-0123456789')).toBeNull();
    expect(verifyToken('not-a-token', SECRET)).toBeNull();
    expect(verifyToken(signToken(user, SECRET, -60), SECRET)).toBeNull();
  });
});

describe('connection string normalization', () => {
  it('moves sslmode into an explicit ssl option and drops channel_binding', () => {
    const n = normalizeConnectionString('postgresql://u:p@host/db?sslmode=require&channel_binding=require');
    expect(n.ssl).toEqual({ rejectUnauthorized: true });
    expect(n.connectionString).not.toContain('sslmode');
    expect(n.connectionString).not.toContain('channel_binding');
    expect(normalizeConnectionString('postgresql://u:p@host/db?sslmode=disable').ssl).toBe(false);
    expect(normalizeConnectionString('postgresql://u:p@host/db').ssl).toBeUndefined();
    expect(normalizeConnectionString('not a url').connectionString).toBe('not a url');
  });
});
