import pg from 'pg';
import type { QueryResult, QueryResultRow } from 'pg';

/** Minimal query interface shared by pg.Pool and pg.Client. */
export interface Db {
  query<R extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<R>>;
}

/**
 * Normalizes a Postgres URI so node-postgres does not emit its sslmode deprecation warning:
 * `sslmode=require|verify-*` is turned into an explicit `ssl` option (still verifying the server
 * certificate, which Neon supports). `channel_binding` is a libpq-only option and is dropped.
 */
export function normalizeConnectionString(connectionString: string): { connectionString: string; ssl?: pg.PoolConfig['ssl'] } {
  try {
    const url = new URL(connectionString);
    const mode = url.searchParams.get('sslmode');
    url.searchParams.delete('channel_binding');
    if (!mode) return { connectionString: url.toString() };
    url.searchParams.delete('sslmode');
    if (mode === 'disable') return { connectionString: url.toString(), ssl: false };
    return { connectionString: url.toString(), ssl: { rejectUnauthorized: mode !== 'no-verify' } };
  } catch {
    return { connectionString };
  }
}

export function createPool(connectionString = process.env.DATABASE_URL ?? process.env.DATABASE_POSTGRES_URI): pg.Pool {
  if (!connectionString) throw new Error('DATABASE_URL is not set (see .env.example)');
  const normalized = normalizeConnectionString(connectionString);
  const pool = new pg.Pool({
    connectionString: normalized.connectionString,
    ssl: normalized.ssl,
    max: 5,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
  // An idle client error (e.g. Neon suspend) must never crash the process.
  pool.on('error', (err) => console.error('[db] idle client error:', err.message));
  return pool;
}
