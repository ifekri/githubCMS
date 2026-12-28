import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import type { QueryResultRow } from 'pg';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiClient, ApiError } from '../src/lib/api.ts';
import { Cms } from '../src/lib/cms.ts';
import { createApp } from '../server/src/app.ts';
import { toNodeHandler } from '../server/src/adapter.ts';
import { signToken } from '../server/src/auth.ts';
import { normalizeConnectionString, type Db } from '../server/src/db.ts';
import { migrate } from '../server/src/migrate.ts';
import { createMediaProcessor } from '../server/src/media-processor.ts';
import type { MediaStore } from '../server/src/media-store.ts';
import type { MediaItem, PostInput } from '../src/types.ts';

try {
  process.loadEnvFile('.env');
} catch {
  // Running in CI: DATABASE_POSTGRES_URI comes from the environment / secret.
}

const DATABASE_URI = process.env.DATABASE_URL ?? process.env.DATABASE_POSTGRES_URI;
const JWT_SECRET = 'integration-test-secret-0123456789';
const ADMIN = { email: 'admin@test.local', password: 'test-password-123' };

describe.skipIf(!DATABASE_URI)('CMS API integration (PostgreSQL, isolated schema)', () => {
  const schema = `test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  let client: pg.Client;
  let server: Server;
  let baseUrl = '';
  let admin: Cms;
  let me: { id: string; email: string; name: string; role: string };
  let categoryId = '';
  let postId = '';
  let processor: ReturnType<typeof createMediaProcessor>;

  const objects = new Map<string, { body: Uint8Array; contentType: string }>();
  const mediaStore: MediaStore = {
    async put(key, body, contentType) {
      objects.set(key, { body, contentType });
    },
    async get(key) {
      return objects.get(key)?.body ?? null;
    },
    async delete(key) {
      objects.delete(key);
    },
    url(key) {
      return `https://files.test/${key}`;
    },
  };

  const anon = (): Cms => new Cms(new ApiClient(baseUrl));

  const triggerRequest = (
    objectKey: string,
    opts: { invocationId?: string; header?: string | null } = {},
  ): Request => {
    const invocationId = opts.invocationId ?? 'inv-test';
    const header = opts.header === undefined ? invocationId : opts.header;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (header) headers['x-neon-trigger-invocation-id'] = header;
    return new Request('http://localhost/process', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        version: 1,
        invocation_id: invocationId,
        trigger: { type: 'storage_object_created', id: 'trigger-1', name: 'media-on-upload' },
        data: { bucket_name: 'media', object_key: objectKey },
      }),
    });
  };

  const validPost = (overrides: Partial<PostInput> = {}): PostInput => ({
    title: 'نوشته آزمایشی',
    slug: 'test-post',
    excerpt: 'خلاصه آزمایشی',
    content: '# عنوان\n\nمتن **آزمایشی**',
    category_id: null,
    tags: ['وب', 'تست'],
    status: 'draft',
    featured_image: '',
    ...overrides,
  });

  beforeAll(async () => {
    const norm = normalizeConnectionString(DATABASE_URI as string);
    client = new pg.Client({ connectionString: norm.connectionString, ssl: norm.ssl });
    await client.connect();
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    await migrate(client, { adminEmail: ADMIN.email, adminPassword: ADMIN.password });

    const db: Db = {
      query: <R extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]) => client.query<R>(text, params),
    };
    const app = createApp({ db, jwtSecret: JWT_SECRET, tokenTtlSeconds: 3600, mediaStore });
    processor = createMediaProcessor({ db, store: mediaStore, bucket: 'media' });
    server = createServer(toNodeHandler(app));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    admin = anon();
    const login = await admin.login(ADMIN.email, ADMIN.password);
    admin.api.setToken(login.token);
    me = login.user;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (client) {
      await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => undefined);
      await client.end();
    }
  });

  it('serves health and CORS preflight', async () => {
    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });

    const pre = await fetch(`${baseUrl}/collections/posts`, { method: 'OPTIONS' });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('*');
    expect(pre.headers.get('access-control-allow-methods')).toContain('PATCH');
    expect(pre.headers.get('access-control-allow-headers')).toContain('Authorization');
  });

  it('authenticates users and rejects bad or expired tokens', async () => {
    await expect(anon().login(ADMIN.email, 'wrong-password')).rejects.toMatchObject({ status: 401, code: 'invalid_credentials' });
    await expect(anon().login('nobody@test.local', ADMIN.password)).rejects.toMatchObject({ status: 401 });

    expect(me.email).toBe(ADMIN.email);
    expect(me.role).toBe('admin');
    expect((me as unknown as Record<string, unknown>).password_hash).toBeUndefined();
    expect((await admin.me()).id).toBe(me.id);

    const expired = signToken({ id: me.id, email: me.email, role: me.role }, JWT_SECRET, -60);
    const withExpired = new ApiClient(baseUrl);
    withExpired.setToken(expired);
    await expect(withExpired.get('/auth/me')).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
    await expect(anon().me()).rejects.toMatchObject({ status: 401 });

    await expect(admin.logout()).resolves.toBeUndefined();
    await expect(anon().api.get('/does-not-exist')).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });

  it('enforces validation and auth on categories', async () => {
    await expect(anon().createCategory({ name: 'x', slug: 'x', description: '' })).rejects.toMatchObject({ status: 401 });

    const err = await admin.createCategory({ name: '', slug: 'bad slug!', description: '' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(422);
    expect((err as ApiError).fields).toHaveProperty('name');
    expect((err as ApiError).fields).toHaveProperty('slug');

    const category = await admin.createCategory({ name: 'فناوری', slug: 'tech', description: 'اخبار فناوری' });
    categoryId = category.id;
    expect(category.id).toMatch(/^[0-9a-f-]{36}$/);
    await expect(admin.createCategory({ name: 'تکراری', slug: 'tech', description: '' })).rejects.toMatchObject({ status: 409, code: 'slug_taken' });

    const pub = await anon().listCategories({ sort: 'name', order: 'asc' });
    expect(pub.total).toBe(1);
    expect(pub.items[0].name).toBe('فناوری');
    expect((await anon().findCategoryBySlug('tech'))?.id).toBe(categoryId);
  });

  it('runs the post lifecycle with draft/publish visibility rules', async () => {
    const post = await admin.createPost(validPost({ slug: 'first-post', category_id: categoryId }));
    postId = post.id;
    expect(post.status).toBe('draft');
    expect(post.published_at).toBeNull();
    expect(post.author_id).toBe(me.id);
    expect(post.tags).toEqual(['وب', 'تست']);

    await expect(admin.createPost(validPost({ slug: 'first-post' }))).rejects.toMatchObject({ status: 409, code: 'slug_taken' });

    const pub = anon();
    expect((await pub.listPosts()).total).toBe(0);
    expect((await admin.listPosts()).total).toBe(1);
    await expect(pub.getPost(post.id)).rejects.toMatchObject({ status: 404 });
    await expect(admin.getPost('not-a-uuid')).rejects.toMatchObject({ status: 404 });
    await expect(pub.createPost(validPost({ slug: 'nope' }))).rejects.toMatchObject({ status: 401 });

    // publish
    const published = await admin.updatePost(post.id, { status: 'published' });
    expect(published.status).toBe('published');
    expect(published.published_at).toBeTruthy();
    const pubList = await pub.listPosts();
    expect(pubList.total).toBe(1);
    expect(pubList.items[0].slug).toBe('first-post');
    expect((await pub.findPostBySlug('first-post'))?.id).toBe(post.id);
    await expect(pub.findPostBySlug('missing')).resolves.toBeNull();

    // anonymous callers never see drafts, even when asking for them
    expect((await pub.listPosts({ status: 'draft' })).total).toBe(1);
    expect((await admin.listPosts({ status: 'draft' })).total).toBe(0);
    expect((await admin.listPosts({ status: 'published' })).total).toBe(1);

    // search, filter, escaping of LIKE wildcards
    expect((await pub.listPosts({ q: 'آزمایشی' })).total).toBe(1);
    expect((await pub.listPosts({ q: 'ناموجود' })).total).toBe(0);
    expect((await pub.listPosts({ q: '%' })).total).toBe(0);
    expect((await pub.listPosts({ category_id: categoryId })).total).toBe(1);
    expect((await pub.listPosts({ category_id: '00000000-0000-0000-0000-000000000000' })).total).toBe(0);
    expect((await pub.listPosts({ tag: 'وب' })).total).toBe(1);
    expect((await pub.listPosts({ tag: 'تست' })).items[0]?.id).toBe(post.id);
    expect((await pub.listPosts({ tag: 'وبی' })).total).toBe(0);
    expect((await pub.listPosts({ tag: 'ناموجود' })).total).toBe(0);

    // sorting / limits
    await expect(pub.listPosts({ sort: 'password_hash' })).rejects.toMatchObject({ status: 400 });
    const limited = await pub.listPosts({ limit: 1, offset: 0, sort: 'published_at', order: 'desc' });
    expect(limited.items).toHaveLength(1);
    expect(limited.limit).toBe(1);
    await expect(pub.updatePost(post.id, { title: 'هک' })).rejects.toMatchObject({ status: 401 });
    await expect(pub.deletePost(post.id)).rejects.toMatchObject({ status: 401 });
  });

  it('validates every post field and rejects bad references', async () => {
    const bad = await admin
      .createPost({ title: '', slug: 'bad slug!', excerpt: '', content: '', category_id: 'nope', tags: [], status: 'draft', featured_image: 'javascript:alert(1)' })
      .catch((e: unknown) => e);
    expect(bad).toBeInstanceOf(ApiError);
    expect((bad as ApiError).status).toBe(422);
    for (const field of ['title', 'slug', 'category_id', 'featured_image']) {
      expect((bad as ApiError).fields).toHaveProperty(field);
    }

    const orphan = await admin
      .createPost(validPost({ slug: 'orphan', category_id: '00000000-0000-0000-0000-000000000000' }))
      .catch((e: unknown) => e);
    expect(orphan).toBeInstanceOf(ApiError);
    expect((orphan as ApiError).status).toBe(400);
    expect((orphan as ApiError).code).toBe('invalid_reference');

    await expect(admin.createPost(validPost({ slug: 'bad-status', status: 'archived' as never }))).rejects.toMatchObject({ status: 422 });
    const badTag = await admin.createPost(validPost({ slug: 'bad-tag', tags: ['ok', 'a/b'] })).catch((e: unknown) => e);
    expect(badTag).toBeInstanceOf(ApiError);
    expect((badTag as ApiError).status).toBe(422);
    expect((badTag as ApiError).fields).toHaveProperty('tags');
    await expect(admin.updatePost(postId, {})).rejects.toMatchObject({ status: 422 });
  });

  it('reads and updates site settings', async () => {
    const pub = anon();
    const initial = await pub.getSettings();
    expect(initial.id).toBe(1);
    expect(initial.site_title.length).toBeGreaterThan(0);
    expect(initial.language).toBe('en');

    await expect(pub.saveSettings({ site_title: 'هک' })).rejects.toMatchObject({ status: 401 });

    const seo = await admin.saveSettings({
      language: 'fa',
      site_title: 'سایت آزمایشی',
      tagline: 'شعار تست',
      description: 'توضیح',
      footer_text: '© تست',
      site_url: 'https://example.com/blog',
      og_image: '/images/og.jpg',
      keywords: 'فناوری، وب',
      google_verification: 'google-code',
      bing_verification: 'bing-code',
    });
    expect(seo.language).toBe('fa');
    expect(seo.site_title).toBe('سایت آزمایشی');
    expect(seo.tagline).toBe('شعار تست');
    expect(seo.site_url).toBe('https://example.com/blog');
    expect(seo.og_image).toBe('/images/og.jpg');
    expect((await pub.getSettings()).keywords).toBe('فناوری، وب');
    expect((await pub.getSettings()).google_verification).toBe('google-code');
    await expect(admin.saveSettings({ site_title: '' })).rejects.toMatchObject({ status: 422 });
    await expect(admin.saveSettings({ language: 'de' as 'fa' })).rejects.toMatchObject({ status: 422 });
    await expect(admin.saveSettings({ site_url: 'ftp://example.com' })).rejects.toMatchObject({ status: 422 });
    await expect(admin.saveSettings({ og_image: 'javascript:alert(1)' })).rejects.toMatchObject({ status: 422 });
    await expect(admin.saveSettings({})).rejects.toMatchObject({ status: 422 });
  });

  it('manages pages with the same draft/publish rules', async () => {
    const page = await admin.createPage({ title: 'درباره ما', slug: 'about', content: 'ما کی هستیم', status: 'published' });
    expect(page.published_at).toBeTruthy();
    const draft = await admin.createPage({ title: 'مخفی', slug: 'secret', content: '', status: 'draft' });

    const pub = anon();
    expect((await pub.findPageBySlug('about'))?.id).toBe(page.id);
    expect((await pub.listPages()).items.map((p) => p.slug)).toEqual(['about']);
    await expect(pub.getPage(draft.id)).rejects.toMatchObject({ status: 404 });
    expect((await admin.listPages()).total).toBe(2);
    expect((await pub.listPages({ q: 'درباره' })).total).toBe(1);

    // unpublishing keeps the original published_at
    const unpublished = await admin.updatePage(page.id, { status: 'draft' });
    expect(unpublished.published_at).toBe(page.published_at);
    expect((await pub.listPages()).total).toBe(0);
  });

  it('uploads images and optimizes them through the media trigger processor', async () => {
    const png = await sharp({
      create: { width: 2400, height: 1400, channels: 3, background: { r: 30, g: 110, b: 190 } },
    })
      .png()
      .toBuffer();
    const created = await admin.api.upload<MediaItem>(
      '/media',
      new Blob([new Uint8Array(png)], { type: 'image/png' }),
      { 'Content-Type': 'image/png', 'X-File-Name': encodeURIComponent('تصویر تست.png') },
    );
    expect(created.status).toBe('pending');
    expect(created.filename).toBe('تصویر تست.png');
    const originalKey = `originals/${created.id}.png`;
    expect(objects.get(originalKey)?.body.byteLength).toBe(png.byteLength);

    const anonUpload = await fetch(`${baseUrl}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: new Uint8Array(png),
    });
    expect(anonUpload.status).toBe(401);
    await expect(
      admin.api.upload('/media', new Blob(['x'], { type: 'text/plain' }), { 'Content-Type': 'text/plain' }),
    ).rejects.toMatchObject({ status: 415, code: 'unsupported_media_type' });
    await expect(anon().getMedia(created.id)).rejects.toMatchObject({ status: 401 });

    // Trigger deliveries without a matching invocation id are rejected.
    const noHeader = await processor(triggerRequest(originalKey, { header: null }));
    expect(noHeader.status).toBe(401);
    const mismatch = await processor(triggerRequest(originalKey, { invocationId: 'a', header: 'b' }));
    expect(mismatch.status).toBe(401);

    const processed = await processor(triggerRequest(originalKey, { invocationId: `inv-${created.id}` }));
    expect(processed.status).toBe(200);
    expect(await processed.json()).toMatchObject({ ok: true, id: created.id, width: 1600, height: 933 });
    expect(objects.has(originalKey)).toBe(false); // original cleaned up after processing
    const outputKey = `media/${created.id}.webp`;
    expect(objects.get(outputKey)?.contentType).toBe('image/webp');
    const meta = await sharp(objects.get(outputKey)!.body).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 1600, height: 933 });

    const item = await admin.getMedia(created.id);
    expect(item).toMatchObject({
      status: 'ready',
      content_type: 'image/webp',
      width: 1600,
      height: 933,
      url: `https://files.test/${outputKey}`,
    });
    expect(item.size_bytes).toBe(objects.get(outputKey)!.body.byteLength);
    expect((await admin.listMedia()).items.some((m) => m.id === created.id)).toBe(true);

    // A corrupt upload is marked failed (so the UI can show the error) instead of retrying forever.
    const bad = await admin.api.upload<MediaItem>(
      '/media',
      new Blob([new TextEncoder().encode('not an image')], { type: 'image/png' }),
      { 'Content-Type': 'image/png', 'X-File-Name': 'bad.png' },
    );
    const badProcessed = await processor(
      triggerRequest(`originals/${bad.id}.png`, { invocationId: `inv-${bad.id}` }),
    );
    expect(badProcessed.status).toBe(200);
    expect(await badProcessed.json()).toMatchObject({ ok: false, code: 'invalid_image' });
    const failed = await admin.getMedia(bad.id);
    expect(failed.status).toBe('failed');
    expect(failed.error.length).toBeGreaterThan(0);

    // Deleting removes bucket objects and the database row.
    await admin.deleteMedia(created.id);
    expect(objects.has(outputKey)).toBe(false);
    await expect(admin.getMedia(created.id)).rejects.toMatchObject({ status: 404 });
    await admin.deleteMedia(bad.id);
    expect(objects.has(`originals/${bad.id}.png`)).toBe(false);
  });

  it('generates unique slugs', async () => {
    expect(await admin.uniqueSlug('posts', 'نوشته آزمایشی')).toBe('نوشته-آزمایشی');
    expect(await admin.uniqueSlug('posts', 'first-post')).toBe('first-post-2');
    expect(await admin.uniqueSlug('posts', 'first-post', postId)).toBe('first-post');
    expect(await admin.uniqueSlug('pages', 'about')).toBe('about-2');
  });

  it('deletes posts and nulls category references when a category is removed', async () => {
    const second = await admin.createPost(validPost({ slug: 'second', category_id: categoryId }));

    await expect(anon().deletePost(second.id)).rejects.toMatchObject({ status: 401 });
    await admin.deletePost(second.id);
    await expect(admin.getPost(second.id)).rejects.toMatchObject({ status: 404, code: 'not_found' });
    await expect(admin.deletePost(second.id)).rejects.toMatchObject({ status: 404 });

    const third = await admin.createPost(validPost({ slug: 'third', category_id: categoryId }));
    await admin.deleteCategory(categoryId);
    expect((await admin.getPost(third.id)).category_id).toBeNull();
    await expect(admin.deleteCategory(categoryId)).rejects.toMatchObject({ status: 404 });

    await admin.deletePost(postId);
    expect((await admin.listPosts()).total).toBe(1);
  });
});
