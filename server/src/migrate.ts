import type { Db } from './db.ts';
import { hashPassword } from './auth.ts';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'editor')),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  excerpt text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  category_id uuid REFERENCES categories(id) ON DELETE SET NULL,
  tags text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  featured_image text NOT NULL DEFAULT '',
  author_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX IF NOT EXISTS posts_status_published_at_idx ON posts (status, published_at DESC);
CREATE INDEX IF NOT EXISTS posts_category_id_idx ON posts (category_id);
CREATE INDEX IF NOT EXISTS posts_tags_gin_idx ON posts USING GIN (tags);

CREATE TABLE IF NOT EXISTS pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  content text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

CREATE TABLE IF NOT EXISTS media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename text NOT NULL DEFAULT '',
  alt text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
  content_type text NOT NULL DEFAULT '',
  size_bytes integer NOT NULL DEFAULT 0,
  width integer,
  height integer,
  original_key text NOT NULL,
  object_key text NOT NULL DEFAULT '',
  url text NOT NULL DEFAULT '',
  error text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS media_created_at_idx ON media (created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'fa')),
  site_title text NOT NULL DEFAULT 'My Site',
  tagline text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  footer_text text NOT NULL DEFAULT '',
  site_url text NOT NULL DEFAULT '',
  og_image text NOT NULL DEFAULT '',
  keywords text NOT NULL DEFAULT '',
  google_verification text NOT NULL DEFAULT '',
  bing_verification text NOT NULL DEFAULT '',
  private_mode boolean NOT NULL DEFAULT false,
  allowed_ips text NOT NULL DEFAULT '',
  allow_search_engines boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Upgrade databases created before the bilingual / SEO settings existed.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'en';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS site_url text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS og_image text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS keywords text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS google_verification text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS bing_verification text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS private_mode boolean NOT NULL DEFAULT false;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS allowed_ips text NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS allow_search_engines boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  price text NOT NULL DEFAULT '0' CHECK (price ~ '^[0-9]+(\.[0-9]+)?$'),
  currency text NOT NULL DEFAULT 'BTC' CHECK (currency IN ('BTC', 'TRX', 'ETH')),
  image text NOT NULL DEFAULT '',
  file_key text NOT NULL DEFAULT '',
  file_name text NOT NULL DEFAULT '',
  file_content_type text NOT NULL DEFAULT 'application/octet-stream',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX IF NOT EXISTS products_status_published_at_idx ON products (status, published_at DESC);

CREATE TABLE IF NOT EXISTS crypto_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  currency text NOT NULL CHECK (currency IN ('BTC', 'TRX', 'ETH')),
  address text NOT NULL,
  label text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (currency, address)
);
CREATE INDEX IF NOT EXISTS crypto_addresses_currency_idx ON crypto_addresses (currency, active);

CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  product_title text NOT NULL,
  product_slug text NOT NULL DEFAULT '',
  amount text NOT NULL DEFAULT '0',
  currency text NOT NULL CHECK (currency IN ('BTC', 'TRX', 'ETH')),
  address text NOT NULL,
  customer_name text NOT NULL DEFAULT '',
  customer_email text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  tx_hash text NOT NULL DEFAULT '',
  file_key text NOT NULL DEFAULT '',
  file_name text NOT NULL DEFAULT '',
  file_content_type text NOT NULL DEFAULT 'application/octet-stream',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
CREATE INDEX IF NOT EXISTS orders_created_at_idx ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);
`;

export interface MigrateOptions {
  adminEmail?: string;
  adminPassword?: string;
  adminName?: string;
}

export interface MigrateResult {
  createdAdmin: string | null;
}

/** Idempotent: creates missing tables and seeds the first admin user when the users table is empty. */
export async function migrate(db: Db, opts: MigrateOptions = {}): Promise<MigrateResult> {
  await db.query(SCHEMA_SQL);
  const { rows } = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM users');
  if (rows[0].count > 0) return { createdAdmin: null };

  const email = opts.adminEmail?.trim().toLowerCase();
  const password = opts.adminPassword;
  if (!email || !password) {
    throw new Error('No users exist yet: set ADMIN_EMAIL and ADMIN_PASSWORD (min 8 chars) and run the migration again.');
  }
  if (password.length < 8) throw new Error('ADMIN_PASSWORD must be at least 8 characters.');
  const hash = await hashPassword(password);
  await db.query('INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $3, $4)', [email, opts.adminName ?? 'مدیر سایت', 'admin', hash]);
  return { createdAdmin: email };
}
