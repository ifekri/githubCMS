import { createNodeServer } from './adapter.ts';
import { createPool } from './db.ts';
import { FILES_BUCKET, MEDIA_BUCKET, createS3MediaStore } from './media-store.ts';
import { migrate } from './migrate.ts';
import { createApp } from './app.ts';

try {
  process.loadEnvFile();
} catch {
  // .env is optional; the host may inject env vars directly.
}

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 16) {
  console.error('JWT_SECRET must be set (at least 16 characters). See .env.example.');
  process.exit(1);
}

const pool = createPool();
const migrated = await migrate(pool, { adminEmail: process.env.ADMIN_EMAIL, adminPassword: process.env.ADMIN_PASSWORD });
if (migrated.createdAdmin) console.log(`[db] seeded admin user: ${migrated.createdAdmin}`);

const port = Number(process.env.PORT ?? 8787);
// Local Node API is optional: production uses the Neon Function `cms` (server/neon/cms.ts).
const { AWS_ENDPOINT_URL_S3: endpoint, AWS_REGION: region, AWS_ACCESS_KEY_ID: accessKeyId, AWS_SECRET_ACCESS_KEY: secretAccessKey } = process.env;
const mediaStore =
  endpoint && region && accessKeyId && secretAccessKey
    ? createS3MediaStore({ bucket: MEDIA_BUCKET, endpoint, region, accessKeyId, secretAccessKey })
    : undefined;
const fileStore =
  endpoint && region && accessKeyId && secretAccessKey
    ? createS3MediaStore({ bucket: FILES_BUCKET, endpoint, region, accessKeyId, secretAccessKey })
    : undefined;

const app = createApp({ db: pool, jwtSecret, corsOrigin: process.env.CORS_ORIGIN ?? '*', mediaStore, fileStore });
const server = createNodeServer(app);

server.listen(port, () => console.log(`[api] listening on http://localhost:${port}`));

function shutdown(): void {
  server.close(() => {
    pool.end().finally(() => process.exit(0));
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
