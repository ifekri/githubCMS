import pg from 'pg';
import { attachDatabasePool } from '@neon/functions';
import { parseEnv } from '@neon/env';
import config from '../../neon.ts';
import { normalizeConnectionString } from '../src/db.ts';
import { MEDIA_BUCKET, createS3MediaStore } from '../src/media-store.ts';
import { createMediaProcessor } from '../src/media-processor.ts';

// Module scope: one pool per isolate, reused across trigger deliveries.
const env = parseEnv(config, 'media');
const normalized = normalizeConnectionString(env.postgres.databaseUrl);
const pool = new pg.Pool({
  connectionString: normalized.connectionString,
  ssl: normalized.ssl,
  max: 5,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
});
pool.on('error', (err) => console.error('[db] idle client error:', err.message));
attachDatabasePool(pool);

const store = createS3MediaStore({ bucket: MEDIA_BUCKET, ...env.storage });

export default createMediaProcessor({ db: pool, store, bucket: MEDIA_BUCKET });
