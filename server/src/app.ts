import type { Db } from './db.ts';
import { evaluateAccess, isIndexingLocked, normalizeAllowedIps, type AccessInfo, type AccessSettings } from './access.ts';
import { signToken, verifyPassword, verifyToken, type TokenPayload } from './auth.ts';
import { m, requestLang } from './messages.ts';
import { contentDisposition, CURRENCIES, isValidAddress, isValidAmount } from './shop.ts';
import {
  MEDIA_COLUMNS,
  MEDIA_ORIGINALS_PREFIX,
  MAX_PRODUCT_FILE_BYTES,
  MAX_UPLOAD_BYTES,
  PRODUCT_FILES_PREFIX,
  type MediaStore,
} from './media-store.ts';

export interface AppOptions {
  db: Db;
  jwtSecret: string;
  corsOrigin?: string;
  tokenTtlSeconds?: number;
  /** Object storage for `/media`; upload endpoints return 503 when omitted. */
  mediaStore?: MediaStore;
  /** Private object storage for paid product files; product file endpoints return 503 when omitted. */
  fileStore?: MediaStore;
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

const ORDER_COLUMNS = 'id, token, product_id, product_title, product_slug, amount, currency, address, customer_name, customer_email, status, tx_hash, file_name, created_at, updated_at, paid_at';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ORDER_TOKEN_RE = /^[a-f0-9]{48}$/;

function randomOrderToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

type FieldSpec =
  | { type: 'string'; max: number; required?: boolean; default?: string; trim?: boolean; slug?: boolean; url?: boolean; absoluteUrl?: boolean }
  | { type: 'enum'; values: readonly string[]; required?: boolean; default?: string }
  | { type: 'boolean'; default?: boolean }
  | { type: 'uuid' }
  | { type: 'string[]'; maxItems: number; maxLen: number };

type FieldValidator = (
  data: Record<string, unknown>,
  existing: Record<string, unknown> | null,
  lang: Lang,
) => void;

interface CollectionDef {
  table: string;
  /** Has a status column: anonymous reads only see published rows. */
  publicStatus?: boolean;
  /** Every operation (including reads) requires an authenticated user. */
  adminOnly?: boolean;
  /** Fields removed from anonymous responses (e.g. private storage keys). */
  privateFields?: string[];
  /** Sets author_id from the authenticated user on create. */
  author?: boolean;
  /** Supports `?tag=` exact tag filtering. */
  tags?: boolean;
  search: string[];
  sort: string[];
  fields: Record<string, FieldSpec>;
  validate?: FieldValidator;
}

function validationError(lang: Lang, field: string, message: string): HttpError {
  return new HttpError(422, 'validation_failed', m(lang, 'validationFailed'), { [field]: message });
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
  products: {
    table: 'products',
    publicStatus: true,
    privateFields: ['file_key'],
    search: ['title', 'description'],
    sort: ['created_at', 'updated_at', 'published_at', 'title'],
    fields: {
      title: { type: 'string', max: 200, required: true },
      slug: { type: 'string', max: 200, required: true, slug: true },
      description: { type: 'string', max: 20_000, trim: false, default: '' },
      price: { type: 'string', max: 40, required: true },
      currency: { type: 'enum', values: CURRENCIES, default: 'BTC' },
      image: { type: 'string', max: 2000, default: '', url: true },
      file_key: { type: 'string', max: 300, default: '' },
      file_name: { type: 'string', max: 200, default: '' },
      file_content_type: { type: 'string', max: 100, default: 'application/octet-stream' },
      status: { type: 'enum', values: ['draft', 'published'], default: 'draft' },
    },
    validate(data, existing, lang) {
      const merged = { ...(existing ?? {}), ...data };
      if ('price' in data) {
        const price = String(data.price);
        if (!/^\d+(\.\d+)?$/.test(price)) throw validationError(lang, 'price', m(lang, 'invalidDecimal'));
        if (!isValidAmount(price)) throw validationError(lang, 'price', m(lang, 'positiveAmount'));
      }
      if (merged.status === 'published' && !merged.file_key) {
        throw validationError(lang, 'file_key', m(lang, 'fileRequiredToPublish'));
      }
    },
  },
  crypto_addresses: {
    table: 'crypto_addresses',
    adminOnly: true,
    search: ['address', 'label'],
    sort: ['created_at', 'updated_at', 'currency'],
    fields: {
      currency: { type: 'enum', values: CURRENCIES, required: true },
      address: { type: 'string', max: 120, required: true },
      label: { type: 'string', max: 100, default: '' },
      active: { type: 'boolean', default: true },
    },
    validate(data, existing, lang) {
      if ('address' in data || 'currency' in data) {
        const merged = { ...(existing ?? {}), ...data };
        const currency = String(merged.currency);
        if (!isValidAddress(currency, String(merged.address))) {
          throw validationError(lang, 'address', m(lang, 'invalidAddress', { currency }));
        }
      }
    },
  },
};

const SETTINGS_FIELDS: Record<string, FieldSpec> = {
  language: { type: 'enum', values: ['en', 'fa'], default: 'en' },
  site_title: { type: 'string', max: 150, required: true, default: 'My Site' },
  tagline: { type: 'string', max: 300, default: '' },
  description: { type: 'string', max: 2000, default: '' },
  footer_text: { type: 'string', max: 500, default: '' },
  site_url: { type: 'string', max: 500, default: '', absoluteUrl: true },
  og_image: { type: 'string', max: 2000, default: '', url: true },
  keywords: { type: 'string', max: 500, default: '' },
  google_verification: { type: 'string', max: 200, default: '' },
  bing_verification: { type: 'string', max: 200, default: '' },
  private_mode: { type: 'boolean', default: false },
  allowed_ips: { type: 'string', max: 2000, trim: false, default: '' },
  allow_search_engines: { type: 'boolean', default: true },
};

interface RouteContext {
  user: TokenPayload | null;
  access: AccessInfo;
}

const DEFAULT_ACCESS_SETTINGS: AccessSettings = { private_mode: false, allowed_ips: '', allow_search_engines: true };

/** Public endpoints that must answer even while the private mode lock is active. */
function isAccessExempt(method: string, pathname: string): boolean {
  const seg = pathname.split('/').filter(Boolean);
  if (method === 'GET' && seg.length === 1 && ['health', 'access', 'settings'].includes(seg[0])) return true;
  return method === 'POST' && seg.length === 2 && seg[0] === 'auth' && seg[1] === 'login';
}

type Lang = 'en' | 'fa';

function validateFields(specs: Record<string, FieldSpec>, body: unknown, partial: boolean, lang: Lang): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'invalid_body', m(lang, 'invalidBody'));
  }
  const input = body as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const fields: Record<string, string> = {};

  for (const [key, spec] of Object.entries(specs)) {
    const required = 'required' in spec && spec.required === true;
    let value: unknown = key in input ? input[key] : partial ? undefined : 'default' in spec ? spec.default : undefined;
    if (value === undefined) {
      if (required && !partial) fields[key] = m(lang, 'required');
      continue;
    }
    switch (spec.type) {
      case 'string': {
        if (typeof value !== 'string') { fields[key] = m(lang, 'mustBeText'); break; }
        let text = spec.trim === false ? value : value.trim();
        if (spec.slug) text = text.toLowerCase();
        if ((required || spec.slug) && !text) { fields[key] = m(lang, 'required'); break; }
        if (text.length > spec.max) { fields[key] = m(lang, 'maxChars', { max: spec.max }); break; }
        if (spec.slug && !SLUG_RE.test(text)) { fields[key] = m(lang, 'invalidSlug'); break; }
        if (spec.url && text && !/^(https?:\/\/|\/)/i.test(text)) { fields[key] = m(lang, 'invalidImageUrl'); break; }
        if (spec.absoluteUrl && text && !/^https?:\/\/[^\s]+$/i.test(text)) { fields[key] = m(lang, 'invalidUrl'); break; }
        out[key] = text;
        break;
      }
      case 'enum': {
        if (typeof value !== 'string' || !spec.values.includes(value)) {
          fields[key] = m(lang, 'invalidEnum', { values: spec.values.join(lang === 'fa' ? '، ' : ', ') });
          break;
        }
        out[key] = value;
        break;
      }
      case 'uuid': {
        if (value === null || value === '') { out[key] = null; break; }
        if (typeof value !== 'string' || !UUID_RE.test(value)) { fields[key] = m(lang, 'invalidId'); break; }
        out[key] = value;
        break;
      }
      case 'boolean': {
        if (typeof value !== 'boolean') { fields[key] = m(lang, 'mustBeBoolean'); break; }
        out[key] = value;
        break;
      }
      case 'string[]': {
        if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) { fields[key] = m(lang, 'mustBeTextArray'); break; }
        const items = [...new Set(value.map((v) => (v as string).trim()).filter(Boolean))];
        if (items.length > spec.maxItems) { fields[key] = m(lang, 'maxItems', { max: spec.maxItems }); break; }
        if (items.some((v) => v.length > spec.maxLen)) { fields[key] = m(lang, 'maxItemLength', { max: spec.maxLen }); break; }
        if (items.some((v) => /[\/\\\u0000-\u001f\u007f]/.test(v) || v === '.' || v === '..')) { fields[key] = m(lang, 'invalidTag'); break; }
        out[key] = items;
        break;
      }
    }
  }
  if (Object.keys(fields).length) throw new HttpError(422, 'validation_failed', m(lang, 'validationFailed'), fields);
  return out;
}

const MAX_JSON_BYTES = 1_000_000;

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

async function readJson(request: Request, lang: Lang): Promise<unknown> {
  const bytes = await readBytes(request, MAX_JSON_BYTES, m(lang, 'payloadTooLarge'));
  if (!bytes.byteLength) return {};
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(400, 'invalid_json', m(lang, 'invalidJson'));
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

function handleError(err: unknown, lang: Lang): Response {
  if (err instanceof HttpError) {
    return send(err.status, { error: err.message, code: err.code, ...(err.fields ? { fields: err.fields } : {}) });
  }
  const pgErr = err as { code?: string; constraint?: string };
  if (pgErr?.code === '23505') {
    if (pgErr.constraint?.startsWith('crypto_addresses')) {
      const message = m(lang, 'addressExists');
      return send(409, { error: message, code: 'address_exists', fields: { address: message } });
    }
    return send(409, { error: m(lang, 'slugTaken'), code: 'slug_taken' });
  }
  if (pgErr?.code === '23503') {
    return send(400, { error: m(lang, 'invalidReference'), code: 'invalid_reference' });
  }
  if (pgErr?.code === '22P02') {
    return send(400, { error: m(lang, 'invalidId'), code: 'invalid_id' });
  }
  console.error('[api] unhandled error:', err);
  return send(500, { error: m(lang, 'internalError'), code: 'internal_error' });
}

function parseId(id: string, lang: Lang): string {
  if (!UUID_RE.test(id)) throw new HttpError(404, 'not_found', m(lang, 'notFound'));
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
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept-Language, X-File-Name',
    'Access-Control-Expose-Headers': 'Content-Disposition',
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
  const { db, jwtSecret, mediaStore, fileStore } = opts;
  const ttl = opts.tokenTtlSeconds ?? 7 * 24 * 3600;
  const corsOrigin = opts.corsOrigin ?? '*';

  function getUser(request: Request): TokenPayload | null {
    const header = request.headers.get('authorization');
    if (!header?.startsWith('Bearer ')) return null;
    return verifyToken(header.slice(7).trim(), jwtSecret);
  }

  function requireUser(user: TokenPayload | null, lang: Lang): TokenPayload {
    if (!user) throw new HttpError(401, 'unauthorized', m(lang, 'unauthorized'));
    return user;
  }

  function publicRow(def: CollectionDef, row: unknown, user: TokenPayload | null): unknown {
    if (user || !def.privateFields?.length) return row;
    const copy = { ...(row as Record<string, unknown>) };
    for (const field of def.privateFields) delete copy[field];
    return copy;
  }

  async function listCollection(def: CollectionDef, url: URL, user: TokenPayload | null, lang: Lang) {
    if (def.adminOnly) requireUser(user, lang);
    const params: unknown[] = [];
    const where: string[] = [];
    const add = (sql: (n: number) => string, value: unknown): void => {
      params.push(value);
      where.push(sql(params.length));
    };

    if (user) {
      const status = url.searchParams.get('status');
      if (status) {
        if (!['draft', 'published'].includes(status)) throw new HttpError(400, 'invalid_query', m(lang, 'invalidStatus'));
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
      if (categoryId) add((n) => `category_id = $${n}`, parseId(categoryId, lang));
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
    if (!def.sort.includes(sortParam)) throw new HttpError(400, 'invalid_query', m(lang, 'invalidSort'));
    const order = (url.searchParams.get('order') ?? 'desc').toLowerCase();
    if (order !== 'asc' && order !== 'desc') throw new HttpError(400, 'invalid_query', m(lang, 'invalidOrder'));
    const { limit, offset } = parseListParams(url);

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const countResult = await db.query<{ total: number }>(`SELECT count(*)::int AS total FROM ${def.table} ${whereSql}`, params);
    const listResult = await db.query(
      `SELECT * FROM ${def.table} ${whereSql} ORDER BY ${sortParam} ${order}, id ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );
    return { items: listResult.rows.map((row) => publicRow(def, row, user)), total: countResult.rows[0].total, limit, offset };
  }

  async function getOne(def: CollectionDef, idRaw: string, user: TokenPayload | null, lang: Lang) {
    if (def.adminOnly) requireUser(user, lang);
    const id = parseId(idRaw, lang);
    const { rows } = await db.query(`SELECT * FROM ${def.table} WHERE id = $1`, [id]);
    const row = rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new HttpError(404, 'not_found', m(lang, 'notFound'));
    if (!user && def.publicStatus && row.status !== 'published') throw new HttpError(404, 'not_found', m(lang, 'notFound'));
    return publicRow(def, row, user) as Record<string, unknown>;
  }

  async function createOne(def: CollectionDef, request: Request, user: TokenPayload | null, lang: Lang) {
    const u = requireUser(user, lang);
    const data = validateFields(def.fields, await readJson(request, lang), false, lang);
    def.validate?.(data, null, lang);
    if (def.author) data.author_id = u.sub;
    if (def.publicStatus) data.published_at = data.status === 'published' ? new Date().toISOString() : null;
    const keys = Object.keys(data);
    const sql = `INSERT INTO ${def.table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`;
    const { rows } = await db.query(sql, Object.values(data));
    return rows[0];
  }

  async function updateOne(def: CollectionDef, idRaw: string, request: Request, user: TokenPayload | null, lang: Lang) {
    const u = requireUser(user, lang);
    const existing = await getOne(def, idRaw, u, lang);
    const data = validateFields(def.fields, await readJson(request, lang), true, lang);
    if (Object.keys(data).length === 0) throw new HttpError(422, 'validation_failed', m(lang, 'nothingToUpdate'));
    def.validate?.(data, existing, lang);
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

  async function deleteOne(def: CollectionDef, idRaw: string, user: TokenPayload | null, lang: Lang) {
    requireUser(user, lang);
    const id = parseId(idRaw, lang);
    const result = await db.query(`DELETE FROM ${def.table} WHERE id = $1`, [id]);
    if (!result.rowCount) throw new HttpError(404, 'not_found', m(lang, 'notFound'));
  }

  // ── media ────────────────────────────────────────────────────────────────

  async function listMedia(url: URL, user: TokenPayload | null, lang: Lang) {
    requireUser(user, lang);
    const { limit, offset } = parseListParams(url);
    const countResult = await db.query<{ total: number }>('SELECT count(*)::int AS total FROM media');
    const { rows } = await db.query(
      `SELECT ${MEDIA_COLUMNS} FROM media ORDER BY created_at DESC, id ASC LIMIT $1 OFFSET $2`,
      [limit, offset],
    );
    return { items: rows, total: countResult.rows[0].total, limit, offset };
  }

  async function getMedia(idRaw: string, user: TokenPayload | null, lang: Lang) {
    requireUser(user, lang);
    const id = parseId(idRaw, lang);
    const { rows } = await db.query(`SELECT ${MEDIA_COLUMNS} FROM media WHERE id = $1`, [id]);
    if (!rows[0]) throw new HttpError(404, 'not_found', m(lang, 'imageNotFound'));
    return rows[0];
  }

  async function uploadMedia(request: Request, user: TokenPayload | null, lang: Lang) {
    requireUser(user, lang);
    if (!mediaStore) throw new HttpError(503, 'media_unavailable', m(lang, 'mediaUnavailable'));
    const contentType = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const ext = IMAGE_EXTENSIONS[contentType];
    if (!ext) {
      throw new HttpError(415, 'unsupported_media_type', m(lang, 'unsupportedMediaType'));
    }
    const bytes = await readBytes(request, MAX_UPLOAD_BYTES, m(lang, 'imageTooLarge'));
    if (!bytes.byteLength) throw new HttpError(422, 'validation_failed', m(lang, 'emptyImage'));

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
        .query(`UPDATE media SET status = 'failed', error = $2, updated_at = now() WHERE id = $1`, [id, 'Could not store the file in object storage'])
        .catch(() => undefined);
      throw new HttpError(502, 'storage_error', m(lang, 'storageStoreFailed'));
    }
    // The storage_object_created trigger runs the `media` function to optimize the image and mark the row ready.
    return rows[0];
  }

  async function deleteMedia(idRaw: string, user: TokenPayload | null, lang: Lang) {
    requireUser(user, lang);
    if (!mediaStore) throw new HttpError(503, 'media_unavailable', m(lang, 'mediaUnavailable'));
    const id = parseId(idRaw, lang);
    const { rows } = await db.query<{ original_key: string; object_key: string }>(
      'SELECT original_key, object_key FROM media WHERE id = $1',
      [id],
    );
    const row = rows[0];
    if (!row) throw new HttpError(404, 'not_found', m(lang, 'imageNotFound'));
    try {
      if (row.object_key) await mediaStore.delete(row.object_key);
      if (row.original_key) await mediaStore.delete(row.original_key);
    } catch (err) {
      console.error('[api] media delete failed:', err);
      throw new HttpError(502, 'storage_error', m(lang, 'storageDeleteFailed'));
    }
    await db.query('DELETE FROM media WHERE id = $1', [id]);
  }

  // ── shop: product files, orders, downloads ───────────────────────────────

  async function uploadProductFile(request: Request, user: TokenPayload | null, lang: Lang) {
    requireUser(user, lang);
    if (!fileStore) throw new HttpError(503, 'file_unavailable', m(lang, 'fileUnavailable'));
    const contentType = ((request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() || 'application/octet-stream').slice(0, 100);
    const bytes = await readBytes(request, MAX_PRODUCT_FILE_BYTES, m(lang, 'fileTooLarge'));
    if (!bytes.byteLength) throw validationError(lang, 'file', m(lang, 'emptyFile'));

    const name = safeFileName(request.headers.get('x-file-name')) || 'download.bin';
    const key = `${PRODUCT_FILES_PREFIX}${crypto.randomUUID()}`;
    try {
      await fileStore.put(key, bytes, contentType, 'private, max-age=0');
    } catch (err) {
      console.error('[api] product file upload failed:', err);
      throw new HttpError(502, 'storage_error', m(lang, 'fileStoreFailed'));
    }
    return { file_key: key, file_name: name, file_content_type: contentType, size_bytes: bytes.byteLength };
  }

  async function createOrder(request: Request, lang: Lang) {
    const body = await readJson(request, lang);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'invalid_body', m(lang, 'invalidBody'));
    const input = body as Record<string, unknown>;
    const fields: Record<string, string> = {};
    const productId = typeof input.product_id === 'string' ? input.product_id.trim() : '';
    if (!productId) fields.product_id = m(lang, 'required');
    else if (!UUID_RE.test(productId)) fields.product_id = m(lang, 'invalidId');
    const customerName = typeof input.customer_name === 'string' ? input.customer_name.trim() : '';
    if (!customerName) fields.customer_name = m(lang, 'required');
    else if (customerName.length > 100) fields.customer_name = m(lang, 'maxChars', { max: 100 });
    const customerEmail = typeof input.customer_email === 'string' ? input.customer_email.trim().toLowerCase() : '';
    if (!customerEmail) fields.customer_email = m(lang, 'required');
    else if (customerEmail.length > 200) fields.customer_email = m(lang, 'maxChars', { max: 200 });
    else if (!EMAIL_RE.test(customerEmail)) fields.customer_email = m(lang, 'invalidEmail');
    if (Object.keys(fields).length) throw new HttpError(422, 'validation_failed', m(lang, 'validationFailed'), fields);

    const { rows: productRows } = await db.query(
      `SELECT id, title, slug, price, currency, file_key, file_name, file_content_type FROM products WHERE id = $1 AND status = 'published'`,
      [productId],
    );
    const product = productRows[0] as
      | { id: string; title: string; slug: string; price: string; currency: string; file_key: string; file_name: string; file_content_type: string }
      | undefined;
    if (!product) throw new HttpError(404, 'not_found', m(lang, 'productNotFound'));
    if (!product.file_key) throw new HttpError(422, 'product_unavailable', m(lang, 'productUnavailable'));

    // Each order gets one random active address for the product's currency.
    const { rows: addressRows } = await db.query<{ address: string }>(
      'SELECT address FROM crypto_addresses WHERE currency = $1 AND active = true ORDER BY random() LIMIT 1',
      [product.currency],
    );
    const address = addressRows[0]?.address;
    if (!address) throw new HttpError(422, 'no_payment_address', m(lang, 'noAddress', { currency: product.currency }));

    const token = randomOrderToken();
    const { rows } = await db.query(
      `INSERT INTO orders (token, product_id, product_title, product_slug, amount, currency, address, customer_name, customer_email, file_key, file_name, file_content_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING ${ORDER_COLUMNS}`,
      [
        token,
        product.id,
        product.title,
        product.slug,
        product.price,
        product.currency,
        address,
        customerName,
        customerEmail,
        product.file_key,
        product.file_name,
        product.file_content_type,
      ],
    );
    return rows[0];
  }

  async function getOrderByToken(tokenRaw: string, lang: Lang) {
    if (!ORDER_TOKEN_RE.test(tokenRaw)) throw new HttpError(404, 'not_found', m(lang, 'notFound'));
    const { rows } = await db.query(`SELECT ${ORDER_COLUMNS} FROM orders WHERE token = $1`, [tokenRaw]);
    if (!rows[0]) throw new HttpError(404, 'not_found', m(lang, 'notFound'));
    return rows[0];
  }

  async function listOrders(url: URL, user: TokenPayload | null, lang: Lang) {
    requireUser(user, lang);
    const params: unknown[] = [];
    const where: string[] = [];
    const status = url.searchParams.get('status');
    if (status) {
      if (status !== 'pending' && status !== 'paid') throw new HttpError(400, 'invalid_query', m(lang, 'invalidStatus'));
      params.push(status);
      where.push(`status = $${params.length}`);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { limit, offset } = parseListParams(url);
    const countResult = await db.query<{ total: number }>(`SELECT count(*)::int AS total FROM orders ${whereSql}`, params);
    const listResult = await db.query(
      `SELECT ${ORDER_COLUMNS} FROM orders ${whereSql} ORDER BY created_at DESC, id ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );
    return { items: listResult.rows, total: countResult.rows[0].total, limit, offset };
  }

  async function updateOrder(idRaw: string, request: Request, user: TokenPayload | null, lang: Lang) {
    requireUser(user, lang);
    const id = parseId(idRaw, lang);
    const body = await readJson(request, lang);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'invalid_body', m(lang, 'invalidBody'));
    const input = body as Record<string, unknown>;
    const fields: Record<string, string> = {};
    let status: 'pending' | 'paid' | undefined;
    if (input.status !== undefined) {
      if (input.status !== 'pending' && input.status !== 'paid') {
        fields.status = m(lang, 'invalidEnum', { values: 'pending, paid' });
      } else {
        status = input.status;
      }
    }
    let txHash: string | undefined;
    if (input.tx_hash !== undefined) {
      if (typeof input.tx_hash !== 'string') fields.tx_hash = m(lang, 'mustBeText');
      else if (input.tx_hash.trim().length > 200) fields.tx_hash = m(lang, 'maxChars', { max: 200 });
      else txHash = input.tx_hash.trim();
    }
    if (Object.keys(fields).length) throw new HttpError(422, 'validation_failed', m(lang, 'validationFailed'), fields);
    if (status === undefined && txHash === undefined) throw new HttpError(422, 'validation_failed', m(lang, 'nothingToUpdate'));

    const sets: string[] = [];
    const params: unknown[] = [];
    if (status !== undefined) {
      params.push(status);
      sets.push(`status = $${params.length}`);
      sets.push(status === 'paid' ? 'paid_at = COALESCE(paid_at, now())' : 'paid_at = NULL');
    }
    if (txHash !== undefined) {
      params.push(txHash);
      sets.push(`tx_hash = $${params.length}`);
    }
    sets.push('updated_at = now()');
    params.push(id);
    const { rows } = await db.query(
      `UPDATE orders SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING ${ORDER_COLUMNS}`,
      params,
    );
    if (!rows[0]) throw new HttpError(404, 'not_found', m(lang, 'notFound'));
    return rows[0];
  }

  async function downloadOrder(token: string, lang: Lang): Promise<Response> {
    if (!ORDER_TOKEN_RE.test(token)) throw new HttpError(404, 'not_found', m(lang, 'notFound'));
    const { rows } = await db.query<{ status: string; file_key: string; file_name: string; file_content_type: string }>(
      'SELECT status, file_key, file_name, file_content_type FROM orders WHERE token = $1',
      [token],
    );
    const order = rows[0];
    if (!order) throw new HttpError(404, 'not_found', m(lang, 'notFound'));
    if (order.status !== 'paid') throw new HttpError(403, 'payment_required', m(lang, 'paymentRequired'));
    if (!order.file_key) throw new HttpError(404, 'not_found', m(lang, 'productUnavailable'));
    if (!fileStore) throw new HttpError(503, 'file_unavailable', m(lang, 'fileUnavailable'));
    const bytes = await fileStore.get(order.file_key);
    if (!bytes) throw new HttpError(404, 'not_found', m(lang, 'productUnavailable'));
    const body = new Uint8Array(bytes);
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': order.file_content_type || 'application/octet-stream',
        'Content-Disposition': contentDisposition(order.file_name || 'download'),
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  async function route(request: Request, method: string, lang: Lang, context: RouteContext): Promise<Response> {
    const url = new URL(request.url);
    const seg = url.pathname.split('/').filter(Boolean).map((s) => {
      try { return decodeURIComponent(s); } catch { return s; }
    });
    const { user, access } = context;

    if (seg.length === 1 && seg[0] === 'health' && method === 'GET') {
      return send(200, { ok: true });
    }

    if (seg.length === 1 && seg[0] === 'access' && method === 'GET') {
      return send(200, access);
    }

    if (seg[0] === 'auth') {
      if (seg.length === 2 && seg[1] === 'login' && method === 'POST') {
        const body = (await readJson(request, lang)) as { email?: unknown; password?: unknown };
        const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body?.password === 'string' ? body.password : '';
        if (!email || !password) throw new HttpError(400, 'validation_failed', m(lang, 'missingCredentials'));
        const { rows } = await db.query('SELECT id, email, name, role, password_hash FROM users WHERE email = $1', [email]);
        const row = rows[0];
        if (!row || !(await verifyPassword(password, row.password_hash as string))) {
          throw new HttpError(401, 'invalid_credentials', m(lang, 'invalidCredentials'));
        }
        const account = { id: row.id as string, email: row.email as string, name: row.name as string, role: row.role as string };
        return send(200, { token: signToken(account, jwtSecret, ttl), user: account });
      }
      if (seg.length === 2 && seg[1] === 'me' && method === 'GET') {
        const u = requireUser(user, lang);
        const { rows } = await db.query('SELECT id, email, name, role, created_at FROM users WHERE id = $1', [u.sub]);
        if (!rows[0]) throw new HttpError(401, 'unauthorized', m(lang, 'accountNotFound'));
        return send(200, rows[0]);
      }
      if (seg.length === 2 && seg[1] === 'logout' && method === 'POST') {
        return send(204);
      }
      throw new HttpError(404, 'not_found', m(lang, 'pathNotFound'));
    }

    if (seg[0] === 'media') {
      if (seg.length === 1) {
        if (method === 'GET') return send(200, await listMedia(url, user, lang));
        if (method === 'POST') return send(201, await uploadMedia(request, user, lang));
      } else if (seg.length === 2) {
        if (method === 'GET') return send(200, await getMedia(seg[1], user, lang));
        if (method === 'DELETE') {
          await deleteMedia(seg[1], user, lang);
          return send(204);
        }
      }
      if (['GET', 'POST', 'DELETE'].includes(method)) throw new HttpError(405, 'method_not_allowed', m(lang, 'methodNotAllowed'));
      throw new HttpError(404, 'not_found', m(lang, 'pathNotFound'));
    }

    if (seg[0] === 'products' && seg.length === 2 && seg[1] === 'file') {
      if (method === 'POST') return send(201, await uploadProductFile(request, user, lang));
      throw new HttpError(405, 'method_not_allowed', m(lang, 'methodNotAllowed'));
    }

    if (seg[0] === 'orders') {
      if (seg.length === 1) {
        if (method === 'GET') return send(200, await listOrders(url, user, lang));
        if (method === 'POST') return send(201, await createOrder(request, lang));
      } else if (seg.length === 2) {
        if (method === 'GET') return send(200, await getOrderByToken(seg[1], lang));
        if (method === 'PATCH') return send(200, await updateOrder(seg[1], request, user, lang));
      } else if (seg.length === 3 && seg[2] === 'download' && method === 'GET') {
        return downloadOrder(seg[1], lang);
      }
      if (['GET', 'POST', 'PATCH'].includes(method)) throw new HttpError(405, 'method_not_allowed', m(lang, 'methodNotAllowed'));
      throw new HttpError(404, 'not_found', m(lang, 'pathNotFound'));
    }

    if (seg[0] === 'collections' && (seg.length === 2 || seg.length === 3)) {
      const def = COLLECTIONS[seg[1]];
      if (!def) throw new HttpError(404, 'not_found', m(lang, 'collectionNotFound'));
      if (seg.length === 2) {
        if (method === 'GET') return send(200, await listCollection(def, url, user, lang));
        if (method === 'POST') return send(201, await createOne(def, request, user, lang));
      } else {
        if (method === 'GET') return send(200, await getOne(def, seg[2], user, lang));
        if (method === 'PATCH' || method === 'PUT') return send(200, await updateOne(def, seg[2], request, user, lang));
        if (method === 'DELETE') {
          await deleteOne(def, seg[2], user, lang);
          return send(204);
        }
      }
      throw new HttpError(405, 'method_not_allowed', m(lang, 'methodNotAllowed'));
    }

    if (seg.length === 1 && seg[0] === 'settings') {
      if (method === 'GET') {
        const { rows } = await db.query('SELECT * FROM settings WHERE id = 1');
        const row = rows[0] as Record<string, unknown> | undefined;
        // Keep the admin's allow list private; authenticated admins still receive it.
        return send(200, row ? (user ? row : { ...row, allowed_ips: '' }) : row);
      }
      if (method === 'PUT' || method === 'PATCH') {
        requireUser(user, lang);
        const data = validateFields(SETTINGS_FIELDS, await readJson(request, lang), true, lang);
        if (typeof data.allowed_ips === 'string') {
          const normalized = normalizeAllowedIps(data.allowed_ips);
          if (!normalized.ok) {
            throw validationError(lang, 'allowed_ips', m(lang, 'invalidAllowedIps', { value: normalized.invalid }));
          }
          data.allowed_ips = normalized.value;
        }
        if (Object.keys(data).length === 0) throw new HttpError(422, 'validation_failed', m(lang, 'nothingToUpdate'));
        data.updated_at = new Date().toISOString();
        const keys = Object.keys(data);
        const sql = `UPDATE settings SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')} WHERE id = 1 RETURNING *`;
        const { rows } = await db.query(sql, Object.values(data));
        return send(200, rows[0]);
      }
      throw new HttpError(405, 'method_not_allowed', m(lang, 'methodNotAllowed'));
    }

    throw new HttpError(404, 'not_found', m(lang, 'pathNotFound'));
  }

  return async (request) => {
    const method = request.method.toUpperCase();
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(corsOrigin) });
    }
    const lang = requestLang(request);
    let response: Response;
    let indexingLocked = false;
    try {
      const user = getUser(request);
      const { rows } = await db.query<AccessSettings>(
        'SELECT private_mode, allowed_ips, allow_search_engines FROM settings WHERE id = 1',
      );
      const accessSettings = rows[0] ?? DEFAULT_ACCESS_SETTINGS;
      indexingLocked = isIndexingLocked(accessSettings);
      const access = evaluateAccess(accessSettings, request, Boolean(user));
      const pathname = new URL(request.url).pathname;
      if (!access.allowed && !isAccessExempt(method, pathname)) {
        throw new HttpError(403, 'access_denied', m(lang, 'accessDenied'));
      }
      response = await route(request, method, lang, { user, access });
    } catch (err) {
      response = handleError(err, lang);
    }
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(corsHeaders(corsOrigin))) headers.set(key, value);
    if (indexingLocked) headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  };
}
