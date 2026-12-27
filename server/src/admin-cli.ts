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

/**
 * Idempotently makes ADMIN_EMAIL/ADMIN_PASSWORD the working admin login (GitHub Actions
 * secret sync). In this single-admin setup, changing the email renames the existing admin
 * account instead of leaving an old login behind.
 */
const pool = createPool();
try {
  const { rows } = await pool.query<{ id: string; role: string; password_hash: string }>(
    'SELECT id, role, password_hash FROM users WHERE email = $1',
    [email],
  );
  let existing = rows[0];
  let changedEmail = false;

  if (!existing) {
    const admins = await pool.query<{ id: string }>(
      "SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 2",
    );
    if (admins.rowCount === 1) {
      existing = { id: admins.rows[0].id, role: 'admin', password_hash: '' };
      changedEmail = true;
    }
  }

  const hash = await hashPassword(password);
  if (!existing) {
    await pool.query(
      'INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $3, $4)',
      [email, process.env.ADMIN_NAME?.trim() || 'مدیر سایت', 'admin', hash],
    );
    console.log('[admin] admin account created from environment');
  } else if (changedEmail) {
    await pool.query('UPDATE users SET email = $1, role = $2, password_hash = $3 WHERE id = $4', [
      email,
      'admin',
      hash,
      existing.id,
    ]);
    console.log('[admin] admin account updated from environment');
  } else if ((await verifyPassword(password, existing.password_hash)) === false || existing.role !== 'admin') {
    await pool.query("UPDATE users SET password_hash = $1, role = 'admin' WHERE id = $2", [hash, existing.id]);
    console.log('[admin] admin password updated from environment');
  } else {
    console.log('[admin] admin account is up to date');
  }
} finally {
  await pool.end();
}
