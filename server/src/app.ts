import type { Db } from './db.ts';
import { signToken, verifyPassword, verifyToken, type TokenPayload } from './auth.ts';
import {
  MEDIA_COLUMNS,
  MEDIA_ORIGINALS_PREFIX,
  MAX_UPLOAD_BYTES,
  type MediaStore,
} from './media-store.ts';

export interface AppOptions {
  db: Db;
  jwtSecret: string;
  corsOrigin?: string;
  tokenTtlSeconds?: number;
  /** Object storage for `/media`; upload endpoints return 503 when omitted. */
  mediaStore?: MediaStore;
}

export type WebHandler = (request: Request) => Promise<Response>;

class HttpError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u;

/** Accepted upload MIME types mapped to the extension used in the storage key. */
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

type FieldSpec =
  | { type: 'string'; max: number; required?: boolean; default?: string; trim?: boolean; slug?: boolean; url?: boolean; absoluteUrl?: boolean }
  | { type: 'enum'; values: readonly string[]; required?: boolean; default?: string }
  | { type: 'uuid' }
  | { type: 'string[]'; maxItems: number; maxLen: number };

interface CollectionDef {
  table: string;
  /** Has a status column: anonymous reads only see published rows. */
  publicStatus?: boolean;
  /** Sets author_id from the authenticated user on create. */
  author?: boolean;
  /** Supports `?tag=` exact tag filtering. */
  tags?: boolean;
  search: string[];
  sort: string[];
  fields: Record<string, FieldSpec>;
}

const COLLECTIONS: Record<string, CollectionDef> = {
  posts: {
    table: 'posts',
    publicStatus: true,
    author: true,
    tags: true,
    search: ['title', 'excerpt', 'content'],
    sort: ['created_at', 'updated_at', 'published_at', 'title'],
    fields: {
      title: { type: 'string', max: 200, required: true },
      slug: { type: 'string', max: 200, required: true, slug: true },
      excerpt: { type: 'string', max: 500, default: '' },
      content: { type: 'string', max: 200_000, trim: false, default: '' },
      category_id: { type: 'uuid' },
      tags: { type: 'string[]', maxItems: 20, maxLen: 40 },
      status: { type: 'enum', values: ['draft', 'published'], default: 'draft' },
      featured_image: { type: 'string', max: 2000, default: '', url: true },
    },
  },
  pages: {
    table: 'pages',
    publicStatus: true,
    search: ['title', 'content'],
    sort: ['created_at', 'updated_at', 'published_at', 'title'],
    fields: {
      title: { type: 'string', max: 200, required: true },
      slug: { type: 'string', max: 200, required: true, slug: true },
      content: { type: 'string', max: 200_000, trim: false, default: '' },
      status: { type: 'enum', values: ['draft', 'published'], default: 'draft' },
    },
  },
  categories: {
    table: 'categories',
    search: ['name', 'description'],
    sort: ['created_at', 'updated_at', 'name'],
    fields: {
      name: { type: 'string', max: 100, required: true },
      slug: { type: 'string', max: 100, required: true, slug: true },
      description: { type: 'string', max: 500, default: '' },
    },
  },
};

const SETTINGS_FIELDS: Record<string, FieldSpec> = {
  site_title: { type: 'string', max: 150, required: true, default: 'سایت من' },
  tagline: { type: 'string', max: 300, default: '' },
  description: { type: 'string', max: 2000, default: '' },
  footer_text: { type: 'string', max: 500, default: '' },
  site_url: { type: 'string', max: 500, default: '', absoluteUrl: true },
  og_image: { type: 'string', max: 2000, default: '', url: true },
  keywords: { type: 'string', max: 500, default: '' },
  google_verification: { type: 'string', max: 200, default: '' },
  bing_verification: { type: 'string', max: 200, default: '' },
};

function validateFields(specs: Record<string, FieldSpec>, body: unknown, partial: boolean): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'invalid_body', 'بدنه درخواست باید یک شیء JSON باشد');
  }
  const input = body as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const fields: Record<string, string> = {};

  for (const [key, spec] of Object.entries(specs)) {
    const required = 'required' in spec && spec.required === true;
    let value: unknown = key in input ? input[key] : partial ? undefined : 'default' in spec ? spec.default : undefined;
    if (value === undefined) {
      if (required && !partial) fields[key] = 'این فیلد الزامی است';
      continue;
    }
    switch (spec.type) {
      case 'string': {
        if (typeof value !== 'string') { fields[key] = 'باید متن باشد'; break; }
        let text = spec.trim === false ? value : value.trim();
        if (spec.slug) text = text.toLowerCase();
        if ((required || spec.slug) && !text) { fields[key] = 'این فیلد الزامی است'; break; }
        if (text.length > spec.max) { fields[key] = `حداکثر ${spec.max} نویسه مجاز است`; break; }
        if (spec.slug && !SLUG_RE.test(text)) { fields[key] = 'نامک فقط می‌تواند شامل حروف، اعداد و خط تیره باشد'; break; }
        if (spec.url && text && !/^(https?:\/\/|\/)/i.test(text)) { fields[key] = 'آدرس تصویر باید با http(s):// یا / شروع شود'; break; }
        if (spec.absoluteUrl && text && !/^https?:\/\/[^\s]+$/i.test(text)) { fields[key] = 'آدرس باید با http(s):// شروع شود'; break; }
        out[key] = text;
        break;
      }
      case 'enum': {
        if (typeof value !== 'string' || !spec.values.includes(value)) {
          fields[key] = `مقدار باید یکی از ${spec.values.join('، ')} باشد`;
          break;
        }
        out[key] = value;
        break;
      }
      case 'uuid': {
        if (value === null || value === '') { out[key] = null; break; }
        if (typeof value !== 'string' || !UUID_RE.test(value)) { fields[key] = 'شناسه نامعتبر است'; break; }
        out[key] = value;
        break;
      }
      case 'string[]': {
        if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) { fields[key] = 'باید آرایه‌ای از متن باشد'; break; }
        const items = [...new Set(value.map((v) => (v as string).trim()).filter(Boolean))];
        if (items.length > spec.maxItems) { fields[key] = `حداکثر ${spec.maxItems} مورد مجاز است`; break; }
        if (items.some((v) => v.length > spec.maxLen)) { fields[key] = `هر مورد حداکثر ${spec.maxLen} نویسه مجاز است`; break; }
        if (items.some((v) => /[\/\\\u0000-\u001f\u007f]/.test(v) || v === '.' || v === '..')) { fields[key] = 'برچسب نباید شامل / یا \\ باشد'; break; }
        out[key] = items;
        break;
      }
    }
  }
  if (Object.keys(fields).length) throw new HttpError(422, 'validation_failed', 'اطلاعات وارد شده معتبر نیست', fields);
  return out;
}

const MAX_JSON_BYTES = 1_000_000;
const JSON_TOO_LARGE = 'حجم درخواست بیش از حد مجاز است';

/** Reads a body while enforcing the byte limit, including chunked bodies with no Content-Length. */
async function readBytes(request: Request, limit: number, message: string): Promise<Uint8Array> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > limit) throw new HttpError(413, 'payload_too_large', message);
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new HttpError(413, 'payload_too_large', message);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function readJson(request: Request): Promise<unknown> {
  const bytes = await readBytes(request, MAX_JSON_BYTES, JSON_TOO_LARGE);
  if (!bytes.byteLength) return {};
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(400, 'invalid_json', 'JSON نامعتبر است');
  }
}

function send(status: number, body?: unknown): Response {
  if (body === undefined) {
    return new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function handleError(err: unknown): Response {
  if (err instanceof HttpError) {
    return send(err.status, { error: err.message, code: err.code, ...(err.fields ? { fields: err.fields } : {}) });
  }
  const pgErr = err as { code?: string };
  if (pgErr?.code === '23505') {
    return send(409, { error: 'این نامک (slug) قبلاً استفاده شده است', code: 'slug_taken' });
  }
  if (pgErr?.code === '23503') {
    return send(400, { error: 'ارجاع (دسته‌بندی) نامعتبر است', code: 'invalid_reference' });
  }
  if (pgErr?.code === '22P02') {
    return send(400, { error: 'شناسه نامعتبر است', code: 'invalid_id' });
  }
  console.error('[api] unhandled error:', err);
  return send(500, { error: 'خطای داخلی سرور', code: 'internal_error' });
}

function parseId(id: string): string {
  if (!UUID_RE.test(id)) throw new HttpError(404, 'not_found', 'موردی یافت نشد');
  return id;
}

function parseListParams(url: URL): { limit: number; offset: number } {
  const limitRaw = Number.parseInt(url.searchParams.get('limit') ?? '', 10);
  const offsetRaw = Number.parseInt(url.searchParams.get('offset') ?? '', 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 20;
  const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0;
  return { limit, offset };
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-File-Name',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function safeFileName(raw: string | null): string {
  if (!raw) return '';
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {
    // keep the raw value when it is not percent-encoded
  }
  return name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
}

export function createApp(opts: AppOptions): WebHandler {
  const { db, jwtSecret, mediaStore } = opts;
  const ttl = opts.tokenTtlSeconds ?? 7 * 24 * 3600;
  const corsOrigin = opts.corsOrigin ?? '*';

  function getUser(request: Request): TokenPayload | null {
    const header = request.headers.get('authorization');
    if (!header?.startsWith('Bearer ')) return null;
    return verifyToken(header.slice(7).trim(), jwtSecret);
  }

  function requireUser(user: TokenPayload | null): TokenPayload {
    if (!user) throw new HttpError(401, 'unauthorized', 'برای این عملیات باید وارد حساب شوید');
    return user;
  }

  async function listCollection(def: CollectionDef, url: URL, user: TokenPayload | null) {
    const params: unknown[] = [];
    const where: string[] = [];
    const add = (sql: (n: number) => string, value: unknown): void => {
      params.push(value);
      where.push(sql(params.length));
    };

    if (user) {
      const status = url.searchParams.get('status');
      if (status) {
        if (!['draft', 'published'].includes(status)) throw new HttpError(400, 'invalid_query', 'وضعیت نامعتبر است');
        add((n) => `status = $${n}`, status);
      }
    } else if (def.publicStatus) {
      where.push(`status = 'published'`);
    }

    if (def.fields.slug) {
      const slug = url.searchParams.get('slug');
      if (slug) add((n) => `slug = $${n}`, slug);
    }
    if (def.fields.category_id) {
      const categoryId = url.searchParams.get('category_id');
      if (categoryId) add((n) => `category_id = $${n}`, parseId(categoryId));
    }
    if (def.tags) {
      const tag = url.searchParams.get('tag')?.trim();
      if (tag) add((n) => `tags @> ARRAY[$${n}]::text[]`, tag);
    }
    const q = url.searchParams.get('q')?.trim();
    if (q) {
      const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      params.push(pattern);
      const n = params.length;
      where.push(`(${def.search.map((f) => `${f} ILIKE $${n}`).join(' OR ')})`);
    }

    const sortParam = url.searchParams.get('sort') ?? 'created_at';
    if (!def.sort.includes(sortParam)) throw new HttpError(400, 'invalid_query', 'پارامتر مرتب‌سازی نامعتبر است');
    const order = (url.searchParams.get('order') ?? 'desc').toLowerCase();
    if (order !== 'asc' && order !== 'desc') throw new HttpError(400, 'invalid_query', 'ترتیب مرتب‌سازی نامعتبر است');
    const { limit, offset } = parseListParams(url);

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const countResult = await db.query<{ total: number }>(`SELECT count(*)::int AS total FROM ${def.table} ${whereSql}`, params);
    const listResult = await db.query(
      `SELECT * FROM ${def.table} ${whereSql} ORDER BY ${sortParam} ${order}, id ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );
    return { items: listResult.rows, total: countResult.rows[0].total, limit, offset };
  }

  async function getOne(def: CollectionDef, idRaw: string, user: TokenPayload | null) {
    const id = parseId(idRaw);
    const { rows } = await db.query(`SELECT * FROM ${def.table} WHERE id = $1`, [id]);
    const row = rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'موردی یافت نشد');
    if (!user && def.publicStatus && row.status !== 'published') throw new HttpError(404, 'not_found', 'موردی یافت نشد');
    return row;
  }

  async function createOne(def: CollectionDef, request: Request, user: TokenPayload | null) {
    const u = requireUser(user);
    const data = validateFields(def.fields, await readJson(request), false);
    if (def.author) data.author_id = u.sub;
    if (def.publicStatus) data.published_at = data.status === 'published' ? new Date().toISOString() : null;
    const keys = Object.keys(data);
    const sql = `INSERT INTO ${def.table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`;
    const { rows } = await db.query(sql, Object.values(data));
    return rows[0];
  }

  async function updateOne(def: CollectionDef, idRaw: string, request: Request, user: TokenPayload | null) {
    const u = requireUser(user);
    const existing = await getOne(def, idRaw, u);
    const data = validateFields(def.fields, await readJson(request), true);
    if (Object.keys(data).length === 0) throw new HttpError(422, 'validation_failed', 'هیچ فیلدی برای ویرایش ارسال نشده است');
    if (def.publicStatus && (data.status ?? existing.status) === 'published' && !existing.published_at) {
      data.published_at = new Date().toISOString();
    }
    if (def.author && !existing.author_id) data.author_id = u.sub;
    data.updated_at = new Date().toISOString();
    const keys = Object.keys(data);
    const sql = `UPDATE ${def.table} SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')} WHERE id = $${keys.length + 1} RETURNING *`;
    const { rows } = await db.query(sql, [...Object.values(data), existing.id]);
    return rows[0];
  }

  async function deleteOne(def: CollectionDef, idRaw: string, user: TokenPayload | null) {
    requireUser(user);
    const id = parseId(idRaw);
    const result = await db.query(`DELETE FROM ${def.table} WHERE id = $1`, [id]);
    if (!result.rowCount) throw new HttpError(404, 'not_found', 'موردی یافت نشد');
  }

  // ── media ────────────────────────────────────────────────────────────────

  async function listMedia(url: URL, user: TokenPayload | null) {
    requireUser(user);
    const { limit, offset } = parseListParams(url);
    const countResult = await db.query<{ total: number }>('SELECT count(*)::int AS total FROM media');
    const { rows } = await db.query(
      `SELECT ${MEDIA_COLUMNS} FROM media ORDER BY created_at DESC, id ASC LIMIT $1 OFFSET $2`,
      [limit, offset],
    );
    return { items: rows, total: countResult.rows[0].total, limit, offset };
  }

  async function getMedia(idRaw: string, user: TokenPayload | null) {
    requireUser(user);
    const id = parseId(idRaw);
    const { rows } = await db.query(`SELECT ${MEDIA_COLUMNS} FROM media WHERE id = $1`, [id]);
    if (!rows[0]) throw new HttpError(404, 'not_found', 'تصویری یافت نشد');
    return rows[0];
  }

  async function uploadMedia(request: Request, user: TokenPayload | null) {
    requireUser(user);
    if (!mediaStore) throw new HttpError(503, 'media_unavailable', 'سرویس ذخیره‌سازی تصاویر در دسترس نیست');
    const contentType = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const ext = IMAGE_EXTENSIONS[contentType];
    if (!ext) {
      throw new HttpError(415, 'unsupported_media_type', 'فقط تصویر JPEG، PNG، WebP، GIF یا AVIF مجاز است');
    }
    const bytes = await readBytes(request, MAX_UPLOAD_BYTES, 'حجم تصویر نباید بیشتر از ۵ مگابایت باشد');
    if (!bytes.byteLength) throw new HttpError(422, 'validation_failed', 'فایل تصویر خالی است');

    const filename = safeFileName(request.headers.get('x-file-name')) || `image.${ext}`;
    const id = crypto.randomUUID();
    const originalKey = `${MEDIA_ORIGINALS_PREFIX}${id}.${ext}`;
    const alt = filename.replace(/\.[^.]+$/, '').trim() || filename;
    const { rows } = await db.query(
      `INSERT INTO media (id, filename, alt, status, content_type, size_bytes, original_key)
       VALUES ($1, $2, $3, 'pending', $4, $5, $6)
       RETURNING ${MEDIA_COLUMNS}`,
      [id, filename, alt, contentType, bytes.byteLength, originalKey],
    );
    try {
      await mediaStore.put(originalKey, bytes, contentType, 'private, max-age=0');
    } catch (err) {
      console.error('[api] media upload failed:', err);
      await db
        .query(`UPDATE media SET status = 'failed', error = $2, updated_at = now() WHERE id = $1`, [id, 'ذخیره فایل در فضای ابری ناموفق بود'])
        .catch(() => undefined);
      throw new HttpError(502, 'storage_error', 'ذخیره تصویر در فضای ابری ناموفق بود');
    }
    // The storage_object_created trigger runs the `media` function to optimize the image and mark the row ready.
    return rows[0];
  }

  async function deleteMedia(idRaw: string, user: TokenPayload | null) {
    requireUser(user);
    if (!mediaStore) throw new HttpError(503, 'media_unavailable', 'سرویس ذخیره‌سازی تصاویر در دسترس نیست');
    const id = parseId(idRaw);
    const { rows } = await db.query<{ original_key: string; object_key: string }>(
      'SELECT original_key, object_key FROM media WHERE id = $1',
      [id],
    );
    const row = rows[0];
    if (!row) throw new HttpError(404, 'not_found', 'تصویری یافت نشد');
    try {
      if (row.object_key) await mediaStore.delete(row.object_key);
      if (row.original_key) await mediaStore.delete(row.original_key);
    } catch (err) {
      console.error('[api] media delete failed:', err);
      throw new HttpError(502, 'storage_error', 'حذف تصویر از فضای ابری ناموفق بود');
    }
    await db.query('DELETE FROM media WHERE id = $1', [id]);
  }

  async function route(request: Request, method: string): Promise<Response> {
    const url = new URL(request.url);
    const seg = url.pathname.split('/').filter(Boolean).map((s) => {
      try { return decodeURIComponent(s); } catch { return s; }
    });
    const user = getUser(request);

    if (seg.length === 1 && seg[0] === 'health' && method === 'GET') {
      return send(200, { ok: true });
    }

    if (seg[0] === 'auth') {
      if (seg.length === 2 && seg[1] === 'login' && method === 'POST') {
        const body = (await readJson(request)) as { email?: unknown; password?: unknown };
        const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body?.password === 'string' ? body.password : '';
        if (!email || !password) throw new HttpError(400, 'validation_failed', 'ایمیل و رمز عبور را وارد کنید');
        const { rows } = await db.query('SELECT id, email, name, role, password_hash FROM users WHERE email = $1', [email]);
        const row = rows[0];
        if (!row || !(await verifyPassword(password, row.password_hash as string))) {
          throw new HttpError(401, 'invalid_credentials', 'ایمیل یا رمز عبور نادرست است');
        }
        const account = { id: row.id as string, email: row.email as string, name: row.name as string, role: row.role as string };
        return send(200, { token: signToken(account, jwtSecret, ttl), user: account });
      }
      if (seg.length === 2 && seg[1] === 'me' && method === 'GET') {
        const u = requireUser(user);
        const { rows } = await db.query('SELECT id, email, name, role, created_at FROM users WHERE id = $1', [u.sub]);
        if (!rows[0]) throw new HttpError(401, 'unauthorized', 'حساب کاربری یافت نشد');
        return send(200, rows[0]);
      }
      if (seg.length === 2 && seg[1] === 'logout' && method === 'POST') {
        return send(204);
      }
      throw new HttpError(404, 'not_found', 'مسیر یافت نشد');
    }

    if (seg[0] === 'media') {
      if (seg.length === 1) {
        if (method === 'GET') return send(200, await listMedia(url, user));
        if (method === 'POST') return send(201, await uploadMedia(request, user));
      } else if (seg.length === 2) {
        if (method === 'GET') return send(200, await getMedia(seg[1], user));
        if (method === 'DELETE') {
          await deleteMedia(seg[1], user);
          return send(204);
        }
      }
      if (['GET', 'POST', 'DELETE'].includes(method)) throw new HttpError(405, 'method_not_allowed', 'متد درخواست مجاز نیست');
      throw new HttpError(404, 'not_found', 'مسیر یافت نشد');
    }

    if (seg[0] === 'collections' && (seg.length === 2 || seg.length === 3)) {
      const def = COLLECTIONS[seg[1]];
      if (!def) throw new HttpError(404, 'not_found', 'مجموعه یافت نشد');
      if (seg.length === 2) {
        if (method === 'GET') return send(200, await listCollection(def, url, user));
        if (method === 'POST') return send(201, await createOne(def, request, user));
      } else {
        if (method === 'GET') return send(200, await getOne(def, seg[2], user));
        if (method === 'PATCH' || method === 'PUT') return send(200, await updateOne(def, seg[2], request, user));
        if (method === 'DELETE') {
          await deleteOne(def, seg[2], user);
          return send(204);
        }
      }
      throw new HttpError(405, 'method_not_allowed', 'متد درخواست مجاز نیست');
    }

    if (seg.length === 1 && seg[0] === 'settings') {
      if (method === 'GET') {
        const { rows } = await db.query('SELECT * FROM settings WHERE id = 1');
        return send(200, rows[0]);
      }
      if (method === 'PUT' || method === 'PATCH') {
        requireUser(user);
        const data = validateFields(SETTINGS_FIELDS, await readJson(request), true);
        if (Object.keys(data).length === 0) throw new HttpError(422, 'validation_failed', 'هیچ فیلدی برای ویرایش ارسال نشده است');
        data.updated_at = new Date().toISOString();
        const keys = Object.keys(data);
        const sql = `UPDATE settings SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')} WHERE id = 1 RETURNING *`;
        const { rows } = await db.query(sql, Object.values(data));
        return send(200, rows[0]);
      }
      throw new HttpError(405, 'method_not_allowed', 'متد درخواست مجاز نیست');
    }

    throw new HttpError(404, 'not_found', 'مسیر یافت نشد');
  }

  return async (request) => {
    if (request.method.toUpperCase() === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(corsOrigin) });
    }
    let response: Response;
    try {
      response = await route(request, request.method.toUpperCase());
    } catch (err) {
      response = handleError(err);
    }
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(corsHeaders(corsOrigin))) headers.set(key, value);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  };
}
