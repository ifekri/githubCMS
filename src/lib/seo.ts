import type { Settings } from '../types.ts';
import { escapeHtml } from './html.ts';
import { langOf, localeOf } from './i18n.ts';
import { basePrefix } from './router.ts';

export interface SeoMeta {
  /** Full document title, e.g. `عنوان نوشته | نام سایت`. */
  title: string;
  description?: string;
  /** Site-relative app path (without deployment base) used for canonical/OG URLs. */
  path?: string;
  type?: 'website' | 'article';
  image?: string;
  noindex?: boolean;
  keywords?: string[];
  publishedTime?: string;
  modifiedTime?: string;
  section?: string;
  tags?: string[];
  jsonLd?: Record<string, unknown> | Array<Record<string, unknown>>;
}

export function resolveSiteUrl(settings: Pick<Settings, 'site_url'> | undefined, fallback = ''): string {
  const configured = (settings?.site_url ?? '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const fb = (fallback ?? '').trim().replace(/\/+$/, '');
  if (fb) return fb;
  if (typeof location !== 'undefined') return `${location.origin}${basePrefix()}`;
  return '';
}

export function absoluteUrl(path: string, siteUrl: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const origin = (siteUrl ?? '').replace(/\/+$/, '');
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${origin}${p}`;
}

function splitKeywords(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[,،\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function metaTag(attr: 'name' | 'property', key: string, value: string): string {
  return `<meta data-seo ${attr}="${escapeHtml(key)}" content="${escapeHtml(value)}">`;
}

/** Renders the full SEO head fragment (title, meta, canonical, Open Graph, Twitter, JSON-LD). */
export function renderSeoHead(meta: SeoMeta, settings: Settings, siteUrl: string): string {
  const origin = (siteUrl ?? '').replace(/\/+$/, '');
  const locale = localeOf(langOf(settings));
  const description = (meta.description ?? settings.description ?? '').trim();
  const noindex = Boolean(meta.noindex) || Boolean(settings.private_mode) || settings.allow_search_engines === false;
  const canonical = !noindex && meta.path ? absoluteUrl(meta.path, origin) : '';
  const imageRaw = meta.image?.trim() || settings.og_image?.trim() || '';
  const image = imageRaw ? absoluteUrl(imageRaw, origin) : '';
  const keywords = [
    ...new Set([...(meta.keywords ?? []), ...(meta.tags ?? []), ...splitKeywords(settings.keywords)].map((k) => k.trim()).filter(Boolean)),
  ];

  const tags: string[] = [];
  tags.push(`<title data-seo>${escapeHtml(meta.title)}</title>`);
  if (description) tags.push(metaTag('name', 'description', description));
  tags.push(
    `<meta data-seo name="robots" content="${noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large'}">`,
  );
  if (canonical) tags.push(`<link data-seo rel="canonical" href="${escapeHtml(canonical)}">`);
  if (keywords.length) tags.push(metaTag('name', 'keywords', keywords.join(', ')));

  tags.push(metaTag('property', 'og:site_name', settings.site_title));
  tags.push(metaTag('property', 'og:locale', locale.ogLocale));
  tags.push(metaTag('property', 'og:type', meta.type ?? 'website'));
  tags.push(metaTag('property', 'og:title', meta.title));
  if (description) tags.push(metaTag('property', 'og:description', description));
  if (canonical) tags.push(metaTag('property', 'og:url', canonical));
  if (image) tags.push(metaTag('property', 'og:image', image));

  tags.push(metaTag('name', 'twitter:card', image ? 'summary_large_image' : 'summary'));
  tags.push(metaTag('name', 'twitter:title', meta.title));
  if (description) tags.push(metaTag('name', 'twitter:description', description));
  if (image) tags.push(metaTag('name', 'twitter:image', image));

  if (meta.type === 'article') {
    if (meta.publishedTime) tags.push(metaTag('property', 'article:published_time', meta.publishedTime));
    if (meta.modifiedTime) tags.push(metaTag('property', 'article:modified_time', meta.modifiedTime));
    if (meta.section) tags.push(metaTag('property', 'article:section', meta.section));
    for (const tag of meta.tags ?? []) tags.push(metaTag('property', 'article:tag', tag));
  }

  if (settings.google_verification?.trim()) {
    tags.push(metaTag('name', 'google-site-verification', settings.google_verification.trim()));
  }
  if (settings.bing_verification?.trim()) {
    tags.push(metaTag('name', 'msvalidate.01', settings.bing_verification.trim()));
  }
  if (origin && !noindex) {
    tags.push(
      `<link data-seo rel="alternate" type="application/rss+xml" title="${escapeHtml(settings.site_title)}" href="${escapeHtml(absoluteUrl('/rss.xml', origin))}">`,
    );
  }

  const jsonLd = meta.jsonLd ? (Array.isArray(meta.jsonLd) ? meta.jsonLd : [meta.jsonLd]) : [];
  for (const item of jsonLd) {
    const json = JSON.stringify(item).replace(/</g, '\\u003c');
    tags.push(`<script data-seo type="application/ld+json">${json}</script>`);
  }
  return tags.join('\n    ');
}

/** Applies per-route SEO metadata to the live document head (client-side navigation). */
export function applySeo(meta: SeoMeta, settings: Settings, siteUrl?: string): void {
  if (typeof document === 'undefined') return;
  const origin = resolveSiteUrl(settings, siteUrl);
  document.head.querySelectorAll('[data-seo]').forEach((el) => el.remove());
  const tpl = document.createElement('template');
  tpl.innerHTML = renderSeoHead(meta, settings, origin);
  tpl.content.querySelector('title')?.remove();
  document.head.append(tpl.content);
  document.title = meta.title;
}
