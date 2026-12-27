import { createPool } from './db.ts';
import { hashPassword, verifyPassword } from './auth.ts';

try {
  process.loadEnvFile();
} catch {
  // GitHub Actions provides env vars directly.
}

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (!email || !email.includes('@') || /\s/.test(email)) {
  console.error('ADMIN_EMAIL must be set to a valid email address.');
  process.exit(1);
}
if (!password || password.length < 8) {
  console.error('ADMIN_PASSWORD must be set (at least 8 characters).');
  process.exit(1);
}

/** Idempotently makes ADMIN_EMAIL/ADMIN_PASSWORD the working admin login (GitHub Actions secret sync). */
const pool = createPool();
try {
  const { rows } = await pool.query<{ id: string; password_hash: string }>(
    'SELECT id, password_hash FROM users WHERE email = $1',
    [email],
  );
  const existing = rows[0];
  if (!existing) {
    await pool.query(
      'INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $3, $4)',
      [email, process.env.ADMIN_NAME?.trim() || 'مدیر سایت', 'admin', await hashPassword(password)],
    );
    console.log('[admin] admin account created from environment');
  } else if (!(await verifyPassword(password, existing.password_hash))) {
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [
      await hashPassword(password),
      existing.id,
    ]);
    console.log('[admin] admin password updated from environment');
  } else {
    console.log('[admin] admin account is up to date');
  }
} finally {
  await pool.end();
}
