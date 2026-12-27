import { createPool } from './db.ts';
import { migrate } from './migrate.ts';

try {
  process.loadEnvFile();
} catch {
  // env vars may be provided by the shell
}

const pool = createPool();
try {
  const result = await migrate(pool, { adminEmail: process.env.ADMIN_EMAIL, adminPassword: process.env.ADMIN_PASSWORD });
  console.log(result.createdAdmin ? `[db] migration done, admin created: ${result.createdAdmin}` : '[db] migration done, schema up to date');
} finally {
  await pool.end();
}
