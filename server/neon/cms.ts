import pg from 'pg';
import { attachDatabasePool } from '@neon/functions';
import { parseEnv } from '@neon/env';
import config from '../../neon.ts';
import { createApp } from '../src/app.ts';
import { normalizeConnectionString } from '../src/db.ts';
import { FILES_BUCKET, MEDIA_BUCKET, createS3MediaStore } from '../src/media-store.ts';

// Module scope: one pool per isolate, reused across requests.
const env = parseEnv(config, 'cms');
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

const mediaStore = createS3MediaStore({ bucket: MEDIA_BUCKET, ...env.storage });
const fileStore = createS3MediaStore({ bucket: FILES_BUCKET, ...env.storage });
const app = createApp({
  db: pool,
  jwtSecret: env.function.JWT_SECRET,
  corsOrigin: env.function.CORS_ORIGIN ?? '*',
  mediaStore,
  fileStore,
});

export default app;
