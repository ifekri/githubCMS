import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS, type AppContext } from '../src/context.ts';
import { ApiClient } from '../src/lib/api.ts';
import { Cms } from '../src/lib/cms.ts';
import { langOf, localeOf, translator } from '../src/lib/i18n.ts';
import { basePrefix, parsePath } from '../src/lib/router.ts';
import { renderSeoHead, resolveSiteUrl } from '../src/lib/seo.ts';
import type { Category, Page, Post, Product } from '../src/types.ts';
import {
  buildCategoryView,
  buildHomeView,
  buildNotFoundView,
  buildPageView,
  buildPostView,
  buildProductView,
  buildStoreView,
  buildTagView,
  type SiteView,
} from '../src/views/site.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'dist');

function warn(message: string, err?: unknown): void {
  const detail = err instanceof Error ? err.message : err !== undefined ? String(err) : '';
  console.warn(`[prerender] ${message}${detail ? `: ${detail}` : ''}`);
}

function xmlEscape(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch] ?? ch);
}

function defaultSiteUrl(): string {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo || !repo.includes('/')) return '';
  const [owner, name] = repo.split('/');
  if (!owner || !name) return '';
  return name.toLowerCase() === `${owner}.github.io`.toLowerCase()
    ? `https://${owner}.github.io`
    : `https://${owner}.github.io/${name}`;
}

async function readApiUrl(): Promise<string> {
  if (process.env.API_URL?.trim()) return process.env.API_URL.trim().replace(/\/+$/, '');
  try {
    const raw = JSON.parse(await readFile(path.join(rootDir, 'public', 'token.json'), 'utf8')) as { apiUrl?: unknown };
    if (typeof raw.apiUrl === 'string' && raw.apiUrl.trim()) return raw.apiUrl.trim().replace(/\/+$/, '');
  } catch {
    // handled by the caller
  }
  return '';
}

async function listAllPosts(cms: Cms): Promise<Post[]> {
  const items: Post[] = [];
  for (let offset = 0; ; offset += 100) {
    const res = await cms.listPosts({ status: 'published', limit: 100, offset, sort: 'published_at', order: 'desc' });
    items.push(...res.items);
    if (res.items.length === 0 || items.length >= res.total) break;
  }
  return items;
}

async function listAllPages(cms: Cms): Promise<Page[]> {
  const items: Page[] = [];
  for (let offset = 0; ; offset += 100) {
    const res = await cms.listPages({ status: 'published', limit: 100, offset, sort: 'title', order: 'asc' });
    items.push(...res.items);
    if (res.items.length === 0 || items.length >= res.total) break;
  }
  return items;
}

async function listAllCategories(cms: Cms): Promise<Category[]> {
  const items: Category[] = [];
  for (let offset = 0; ; offset += 100) {
    const res = await cms.listCategories({ limit: 100, offset, sort: 'name', order: 'asc' });
    items.push(...res.items);
    if (res.items.length === 0 || items.length >= res.total) break;
  }
  return items;
}

async function listAllProducts(cms: Cms): Promise<Product[]> {
  const items: Product[] = [];
  for (let offset = 0; ; offset += 100) {
    const res = await cms.listProducts({ status: 'published', limit: 100, offset, sort: 'published_at', order: 'desc' });
    items.push(...res.items);
    if (res.items.length === 0 || items.length >= res.total) break;
  }
  return items;
}

function outputPath(routePath: string): string {
  const clean = routePath.split('?')[0].replace(/^\/+|\/+$/g, '');
  const segments = clean
    ? clean.split('/').map((segment) => {
        try {
          return decodeURIComponent(segment);
        } catch {
          return segment;
        }
      })
    : [];
  return segments.length ? path.join(distDir, ...segments, 'index.html') : path.join(distDir, 'index.html');
}

function renderDocument(template: string, head: string, body = '', locale: { htmlLang: string; dir: string } = { htmlLang: 'en', dir: 'ltr' }): string {
  let doc = template.replace(/<title>[\s\S]*?<\/title>\s*/i, '');
  doc = doc.replace(/<html[^>]*>/i, () => `<html lang="${locale.htmlLang}" dir="${locale.dir}">`);
  if (doc.includes('<!--seo-->')) doc = doc.replace('<!--seo-->', () => head);
  else doc = doc.replace('</head>', () => `${head}\n  </head>`);
  if (body) doc = doc.replace('<div id="app"></div>', () => `<div id="app">${body}</div>`);
  return doc;
}

function sitemapXml(siteUrl: string, entries: Array<{ path: string; lastmod?: string }>): string {
  const rows = entries
    .map((entry) => {
      const loc = `${siteUrl}${entry.path.startsWith('/') ? entry.path : `/${entry.path}`}`;
      const lastmod = entry.lastmod ? `<lastmod>${xmlEscape(entry.lastmod)}</lastmod>` : '';
      return `  <url><loc>${xmlEscape(loc)}</loc>${lastmod}</url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`;
}

function rssXml(siteUrl: string, settings: typeof DEFAULT_SETTINGS, posts: Post[]): string {
  const items = posts
    .slice(0, 20)
    .map((post) => {
      const link = `${siteUrl}/post/${encodeURIComponent(post.slug)}`;
      const date = new Date(post.published_at ?? post.created_at);
      const pubDate = Number.isNaN(date.getTime()) ? '' : `<pubDate>${xmlEscape(date.toUTCString())}</pubDate>`;
      const description = post.excerpt || post.title;
      return `    <item>\n      <title>${xmlEscape(post.title)}</title>\n      <link>${xmlEscape(link)}</link>\n      <guid isPermaLink="true">${xmlEscape(link)}</guid>\n      ${pubDate}\n      <description>${xmlEscape(description)}</description>\n    </item>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n    <title>${xmlEscape(settings.site_title)}</title>\n    <link>${xmlEscape(`${siteUrl}/`)}</link>\n    <description>${xmlEscape(settings.description || settings.tagline || settings.site_title)}</description>\n    <language>${xmlEscape(localeOf(langOf(settings)).htmlLang)}</language>\n    <atom:link href="${xmlEscape(`${siteUrl}/rss.xml`)}" rel="self" type="application/rss+xml"/>\n${items}\n  </channel>\n</rss>\n`;
}

function robotsTxt(siteUrl: string): string {
  let adminPath = `${basePrefix()}/admin`;
  if (siteUrl) {
    try {
      const basePath = new URL(siteUrl).pathname.replace(/\/+$/, '');
      adminPath = `${basePath}/admin`;
    } catch {
      // keep base-prefix fallback
    }
  }
  const lines = ['User-agent: *', 'Allow: /', `Disallow: ${adminPath}`, `Disallow: ${adminPath}/`, 'Disallow: /*?q='];
  if (siteUrl) lines.push(`Sitemap: ${siteUrl}/sitemap.xml`);
  return `${lines.join('\n')}\n`;
}

async function main(): Promise<void> {
  const template = await readFile(path.join(distDir, 'index.html'), 'utf8');
  const apiUrl = await readApiUrl();
  const cms = new Cms(new ApiClient(apiUrl || 'http://127.0.0.1:1'));

  let settings = DEFAULT_SETTINGS;
  let apiOk = Boolean(apiUrl);
  if (apiOk) {
    try {
      settings = await cms.getSettings();
    } catch (err) {
      apiOk = false;
      warn('settings could not be loaded; writing SPA shell only', err);
    }
  } else {
    warn('API URL not found; writing SPA shell only');
  }

  const lang = langOf(settings);
  const locale = localeOf(lang);
  const t = translator(lang);
  const envSite = process.env.SITE_URL?.trim() || defaultSiteUrl();
  const siteUrl = resolveSiteUrl(settings, envSite);
  const ctx: AppContext = {
    cms,
    session: null,
    settings,
    siteUrl,
    navigate() {},
    rerender() {},
    setSession() {},
    setSettings() {},
    setTitle() {},
    setSeo() {},
  };

  const writePage = async (routePath: string, view: SiteView): Promise<void> => {
    const head = renderSeoHead(view.seo, settings, siteUrl);
    const file = outputPath(routePath);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, renderDocument(template, head, view.html.value, locale), 'utf8');
  };

  // Private/search-locked mode: emit an empty noindex shell and disallow-all robots.txt so no
  // prerendered content, sitemap or RSS feed can be crawled or indexed during migration.
  if (settings.private_mode || settings.allow_search_engines === false) {
    const lockedHead = renderSeoHead({ title: settings.site_title, noindex: true }, settings, siteUrl);
    await writeFile(path.join(distDir, 'index.html'), renderDocument(template, lockedHead, '', locale), 'utf8');
    await writeFile(path.join(distDir, '404.html'), renderDocument(template, lockedHead, '', locale), 'utf8');
    await mkdir(path.join(distDir, 'admin'), { recursive: true });
    const adminHead = renderSeoHead({ title: `${t('admin.panel')} | ${settings.site_title}`, noindex: true }, settings, siteUrl);
    await writeFile(path.join(distDir, 'admin', 'index.html'), renderDocument(template, adminHead, '', locale), 'utf8');
    await writeFile(path.join(distDir, 'robots.txt'), 'User-agent: *\nDisallow: /\n', 'utf8');
    await rm(path.join(distDir, 'sitemap.xml'), { force: true });
    await rm(path.join(distDir, 'rss.xml'), { force: true });
    console.log('[prerender] site is locked (private mode / search engines disabled); wrote noindex shell only');
    return;
  }

  const sitemapEntries: Array<{ path: string; lastmod?: string }> = [{ path: '/' }];

  if (apiOk) {
    try {
      const [posts, pages, categories, products] = await Promise.all([
        listAllPosts(cms),
        listAllPages(cms),
        listAllCategories(cms),
        listAllProducts(cms),
      ]);

      await writePage('/', await buildHomeView(ctx, parsePath('/')));
      sitemapEntries[0].lastmod = posts[0]?.updated_at;

      try {
        await writePage('/store', await buildStoreView(ctx));
        sitemapEntries.push({ path: '/store', lastmod: products[0]?.updated_at });
      } catch (err) {
        warn('store page skipped', err);
      }
      for (const product of products) {
        try {
          const routePath = `/product/${encodeURIComponent(product.slug)}`;
          await writePage(routePath, await buildProductView(ctx, product.slug));
          sitemapEntries.push({ path: routePath, lastmod: product.updated_at || product.published_at || product.created_at });
        } catch (err) {
          warn(`product ${product.slug} skipped`, err);
        }
      }

      for (const post of posts) {
        try {
          const routePath = `/post/${encodeURIComponent(post.slug)}`;
          await writePage(routePath, await buildPostView(ctx, post.slug));
          sitemapEntries.push({ path: routePath, lastmod: post.updated_at || post.published_at || post.created_at });
        } catch (err) {
          warn(`post ${post.slug} skipped`, err);
        }
      }
      for (const page of pages) {
        try {
          const routePath = `/page/${encodeURIComponent(page.slug)}`;
          await writePage(routePath, await buildPageView(ctx, page.slug));
          sitemapEntries.push({ path: routePath, lastmod: page.updated_at || page.published_at || page.created_at });
        } catch (err) {
          warn(`page ${page.slug} skipped`, err);
        }
      }
      for (const category of categories) {
        try {
          const routePath = `/category/${encodeURIComponent(category.slug)}`;
          await writePage(routePath, await buildCategoryView(ctx, category.slug, parsePath(routePath)));
          sitemapEntries.push({ path: routePath, lastmod: category.updated_at });
        } catch (err) {
          warn(`category ${category.slug} skipped`, err);
        }
      }
      const tags = [...new Set(posts.flatMap((post) => post.tags).filter(Boolean))];
      for (const tag of tags) {
        try {
          const routePath = `/tag/${encodeURIComponent(tag)}`;
          const view = await buildTagView(ctx, tag, parsePath(routePath));
          if (view.seo.noindex) continue;
          await writePage(routePath, view);
          sitemapEntries.push({ path: routePath });
        } catch (err) {
          warn(`tag ${tag} skipped`, err);
        }
      }

      if (siteUrl) await writeFile(path.join(distDir, 'rss.xml'), rssXml(siteUrl, settings, posts), 'utf8');
    } catch (err) {
      warn('content views failed; keeping generated pages and SPA shell', err);
    }
  }

  // Root index must always exist even when the API was unreachable during the build.
  try {
    await readFile(path.join(distDir, 'index.html'), 'utf8');
    const generated = await readFile(outputPath('/'), 'utf8').catch(() => '');
    if (!generated || !generated.includes('data-seo')) {
      const homeHead = renderSeoHead(
        { title: `${settings.site_title}${settings.tagline ? ` | ${settings.tagline}` : ''}`, description: settings.description || settings.tagline, path: '/', type: 'website' },
        settings,
        siteUrl,
      );
      await writeFile(path.join(distDir, 'index.html'), renderDocument(template, homeHead, '', locale), 'utf8');
    }
  } catch {
    // dist/index.html created by Vite should exist
  }

  try {
    const notFoundView = apiOk ? await buildNotFoundView(ctx) : null;
    const head = renderSeoHead(
      notFoundView?.seo ?? { title: t('site.notFoundSeo', { site: settings.site_title }), noindex: true },
      settings,
      siteUrl,
    );
    await writeFile(path.join(distDir, '404.html'), renderDocument(template, head, notFoundView?.html.value ?? '', locale), 'utf8');
  } catch (err) {
    warn('404.html generation failed', err);
  }

  try {
    const adminHead = renderSeoHead({ title: `${t('admin.panel')} | ${settings.site_title}`, noindex: true }, settings, siteUrl);
    await mkdir(path.join(distDir, 'admin'), { recursive: true });
    await writeFile(path.join(distDir, 'admin', 'index.html'), renderDocument(template, adminHead, '', locale), 'utf8');
  } catch (err) {
    warn('admin shell generation failed', err);
  }

  try {
    await writeFile(path.join(distDir, 'robots.txt'), robotsTxt(siteUrl), 'utf8');
    if (siteUrl) {
      await writeFile(path.join(distDir, 'sitemap.xml'), sitemapXml(siteUrl, sitemapEntries), 'utf8');
    }
  } catch (err) {
    warn('robots/sitemap generation failed', err);
  }

  console.log(`[prerender] done: ${sitemapEntries.length} URLs${siteUrl ? ` at ${siteUrl}` : ''}`);
}

main().catch((err) => {
  warn('unexpected failure; continuing with Vite output', err);
});
