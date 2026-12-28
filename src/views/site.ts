import type { AppContext } from '../context.ts';
import { copyText } from '../lib/clipboard.ts';
import { formatDate, formatNumber, readingTime, stripMarkdown, truncate } from '../lib/format.ts';
import { html, raw, setHtml, type SafeHtml } from '../lib/html.ts';
import { langOf, localeOf, translator, type Translator } from '../lib/i18n.ts';
import { renderMarkdownWithToc, type TocItem } from '../lib/markdown.ts';
import { buildPath, routeWithQuery, type ParsedRoute } from '../lib/router.ts';
import { absoluteUrl, resolveSiteUrl, type SeoMeta } from '../lib/seo.ts';
import { toast } from '../lib/toast.ts';
import type { Category, Language, Page, Post } from '../types.ts';
import { paginationHtml } from './components.ts';

const PER_PAGE = 6;

const postHref = (post: Pick<Post, 'slug'>): string => buildPath(`/post/${encodeURIComponent(post.slug)}`);
const pageHref = (page: Pick<Page, 'slug'>): string => buildPath(`/page/${encodeURIComponent(page.slug)}`);
const categoryHref = (cat: Pick<Category, 'slug'>): string => buildPath(`/category/${encodeURIComponent(cat.slug)}`);
const tagHref = (tag: string): string => buildPath(`/tag/${encodeURIComponent(tag)}`);

export interface SiteView {
  html: SafeHtml;
  seo: SeoMeta;
}

function siteOrigin(ctx: AppContext): string {
  return resolveSiteUrl(ctx.settings, ctx.siteUrl);
}

function breadcrumbsHtml(items: Array<{ label: string; href?: string }>, t: Translator): SafeHtml {
  return html`<nav class="breadcrumbs" aria-label="${t('common.breadcrumb')}">
    <ol>
      ${items.map(
        (item, i) =>
          html`<li>${item.href && i < items.length - 1 ? html`<a href="${item.href}">${item.label}</a>` : html`<span aria-current="page">${item.label}</span>`}</li>`,
      )}
    </ol>
  </nav>`;
}

function breadcrumbJsonLd(ctx: AppContext, items: Array<{ name: string; path?: string }>): Record<string, unknown> {
  const origin = siteOrigin(ctx);
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      ...(item.path ? { item: absoluteUrl(item.path, origin) } : {}),
    })),
  };
}

function itemListJsonLd(ctx: AppContext, posts: Post[]): Record<string, unknown> {
  const origin = siteOrigin(ctx);
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: posts.map((post, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: absoluteUrl(`/post/${encodeURIComponent(post.slug)}`, origin),
      name: post.title,
    })),
  };
}

const SEARCH_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>`;

function siteLayout(
  ctx: AppContext,
  pages: Page[],
  content: SafeHtml,
  opts: { search?: string } = {},
): SafeHtml {
  const s = ctx.settings;
  const t = translator(langOf(s));
  const navPages = pages.slice(0, 6);
  const year = new Date().getFullYear();
  return html`<div class="site">
    <a class="skip-link" href="#main-content">${t('common.skipToContent')}</a>
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="${buildPath('/')}">
          <span class="brand-mark">${s.site_title.slice(0, 1)}</span>
          <span class="brand-text">${s.site_title}</span>
        </a>
        <nav class="site-nav" aria-label="${t('common.mainNav')}">
          <a href="${buildPath('/')}">${t('common.home')}</a>
          ${navPages.map((p) => html`<a href="${pageHref(p)}">${p.title}</a>`)}
        </nav>
        <div class="header-actions">
          <form class="header-search" role="search" data-search>
            <input type="search" name="q" placeholder="${t('common.searchPlaceholder')}" value="${opts.search ?? ''}" aria-label="${t('common.searchArticles')}">
            <button class="search-btn" type="submit" aria-label="${t('common.search')}">${raw(SEARCH_ICON)}</button>
          </form>
        </div>
      </div>
    </header>
    <main id="main-content" class="container site-main">${content}</main>
    <footer class="site-footer">
      <div class="container footer-inner">
        <div class="footer-brand">
          <a class="brand" href="${buildPath('/')}">
            <span class="brand-mark">${s.site_title.slice(0, 1)}</span>
            <span class="brand-text">${s.site_title}</span>
          </a>
          ${s.tagline ? html`<p class="footer-tagline muted">${s.tagline}</p>` : ''}
        </div>
        <nav class="footer-links" aria-label="${t('common.footerNav')}">
          <a href="${buildPath('/')}">${t('common.home')}</a>
          ${navPages.map((p) => html`<a href="${pageHref(p)}">${p.title}</a>`)}
          <a href="${buildPath('/rss.xml')}">${t('common.rss')}</a>
        </nav>
      </div>
      <div class="container footer-bottom">
        <p class="footer-note muted">${s.footer_text || t('site.footerRights', { year: formatNumber(year, langOf(s)), site: s.site_title })}</p>
      </div>
    </footer>
  </div>`;
}

let cleanupReading: (() => void) | null = null;
let cleanupTocSpy: (() => void) | null = null;

function bindSite(root: HTMLElement, ctx: AppContext): void {
  const lang = langOf(ctx.settings);
  const t = translator(lang);

  cleanupReading?.();
  cleanupReading = null;
  cleanupTocSpy?.();
  cleanupTocSpy = null;

  root.querySelectorAll<HTMLFormElement>('form[data-search]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const input = form.elements.namedItem('q');
      const q = input instanceof HTMLInputElement ? input.value.trim() : '';
      ctx.navigate(routeWithQuery('/', { q }));
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-copy-link]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const url = btn.dataset.copyLink || (typeof location !== 'undefined' ? location.href : '');
        await copyText(url);
        toast(t('common.linkCopied'));
        btn.classList.add('is-copied');
        window.setTimeout(() => btn.classList.remove('is-copied'), 1600);
      } catch {
        toast(t('common.copyFailed'), 'error');
      }
    });
  });

  // Reading progress bar + active TOC highlight for article pages.
  const article = root.querySelector<HTMLElement>('.article');
  const progress = root.querySelector<HTMLElement>('.reading-progress span');
  if (article && progress) {
    const update = (): void => {
      const rect = article.getBoundingClientRect();
      const max = Math.max(1, rect.height - window.innerHeight);
      const scrolled = Math.min(Math.max(-rect.top, 0), max);
      progress.style.transform = `scaleX(${rect.height <= window.innerHeight ? 1 : scrolled / max})`;
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
    cleanupReading = () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }

  const tocLinks = Array.from(root.querySelectorAll<HTMLAnchorElement>('.toc a[href^="#"]'));
  const headings = Array.from(root.querySelectorAll<HTMLElement>('.prose h2[id], .prose h3[id], .prose h4[id]'));
  if (tocLinks.length && headings.length && typeof IntersectionObserver !== 'undefined') {
    const setActive = (id: string): void => {
      tocLinks.forEach((link) => link.classList.toggle('is-active', link.getAttribute('href') === `#${id}`));
    };
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: '-15% 0px -70% 0px', threshold: 0 },
    );
    headings.forEach((heading) => observer.observe(heading));
    cleanupTocSpy = () => observer.disconnect();
  }
}

function postMeta(post: Post, cat: Category | undefined, lang: Language): SafeHtml {
  const date = post.published_at ?? post.created_at;
  return html`<div class="post-meta">
    ${cat ? html`<a class="post-cat" href="${categoryHref(cat)}">${cat.name}</a>` : ''}
    <time datetime="${date}">${formatDate(date, false, lang)}</time>
    <span class="dot" aria-hidden="true">·</span>
    <span>${readingTime(stripMarkdown(post.content), lang)}</span>
  </div>`;
}

function postList(posts: Post[], cats: Map<string, Category>, t: Translator, lang: Language, featureFirst = false): SafeHtml {
  if (!posts.length) {
    return html`<div class="empty-state">
      <p class="empty-title">${t('common.noResultsTitle')}</p>
      <p class="muted">${t('common.noResultsHint')}</p>
    </div>`;
  }
  return html`<div class="post-list">
    ${posts.map((post, index) => {
      const cat = post.category_id ? cats.get(post.category_id) : undefined;
      const excerpt = post.excerpt || truncate(stripMarkdown(post.content), 170);
      const featured = featureFirst && index === 0;
      return html`<article class="post-card${featured ? ' is-featured' : ''}">
        <div class="post-card-body">
          ${postMeta(post, cat, lang)}
          <h2 class="post-card-title"><a href="${postHref(post)}">${post.title}</a></h2>
          ${excerpt ? html`<p class="post-card-excerpt">${excerpt}</p>` : ''}
          <a class="read-more" href="${postHref(post)}">${t('common.readMore')} <span class="arrow" aria-hidden="true">→</span></a>
        </div>
        ${post.featured_image
          ? html`<a class="post-card-media" href="${postHref(post)}" tabindex="-1" aria-hidden="true"><img src="${post.featured_image}" alt="" loading="lazy"></a>`
          : ''}
      </article>`;
    })}
  </div>`;
}

function postGrid(posts: Post[], cats: Map<string, Category>, t: Translator, lang: Language): SafeHtml {
  return html`<div class="post-grid">
    ${posts.map((post) => {
      const cat = post.category_id ? cats.get(post.category_id) : undefined;
      const excerpt = post.excerpt || truncate(stripMarkdown(post.content), 140);
      return html`<article class="post-card post-card--compact">
        ${post.featured_image
          ? html`<a class="post-card-media" href="${postHref(post)}" tabindex="-1" aria-hidden="true"><img src="${post.featured_image}" alt="" loading="lazy"></a>`
          : ''}
        <div class="post-card-body">
          ${postMeta(post, cat, lang)}
          <h3 class="post-card-title"><a href="${postHref(post)}">${post.title}</a></h3>
          ${excerpt ? html`<p class="post-card-excerpt">${excerpt}</p>` : ''}
          <a class="read-more" href="${postHref(post)}">${t('common.readMore')} <span class="arrow" aria-hidden="true">→</span></a>
        </div>
      </article>`;
    })}
  </div>`;
}

function tocHtml(toc: TocItem[], t: Translator): SafeHtml {
  if (toc.length < 2) return raw('');
  return html`<nav class="toc" aria-label="${t('site.toc')}">
    <p class="toc-title">${t('site.toc')}</p>
    <ol>
      ${toc.map((item) => html`<li class="toc-l${item.level}"><a href="#${item.id}">${item.text}</a></li>`)}
    </ol>
  </nav>`;
}

function shareRow(url: string, title: string, t: Translator): SafeHtml {
  const encodedUrl = encodeURIComponent(url);
  const encodedTitle = encodeURIComponent(title);
  const links: Array<{ brand: string; label: string; href: string }> = [
    { brand: 'Telegram', label: t('site.shareTelegram'), href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedTitle}` },
    { brand: 'X', label: t('site.shareX'), href: `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}` },
    { brand: 'WhatsApp', label: t('site.shareWhatsApp'), href: `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}` },
    { brand: 'LinkedIn', label: t('site.shareLinkedIn'), href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}` },
  ];
  return html`<div class="share-row">
    <span class="share-label">${t('site.share')}</span>
    <div class="share-actions">
      ${links.map(
        (link) =>
          html`<a class="share-link" href="${link.href}" target="_blank" rel="noopener noreferrer" aria-label="${link.label}">${link.brand}</a>`,
      )}
      <button class="share-link" type="button" data-copy-link="${url}">${t('common.copyLink')}</button>
    </div>
  </div>`;
}

// ── Pure view builders (shared by the SPA and the build-time prerenderer) ────

export async function buildHomeView(ctx: AppContext, route: ParsedRoute): Promise<SiteView> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const locale = localeOf(lang);
  const q = route.query.get('q')?.trim() ?? '';
  const page = Math.max(1, Number.parseInt(route.query.get('page') ?? '1', 10) || 1);
  const [posts, categories, pages] = await Promise.all([
    ctx.cms.listPosts({ status: 'published', limit: PER_PAGE, offset: (page - 1) * PER_PAGE, q }),
    ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' }),
    ctx.cms.listPages({ status: 'published', limit: 50, sort: 'title', order: 'asc' }),
  ]);
  const cats = new Map(categories.items.map((c) => [c.id, c]));
  const totalPages = Math.max(1, Math.ceil(posts.total / PER_PAGE));
  const s = ctx.settings;
  const isSearch = Boolean(q);
  const origin = siteOrigin(ctx);

  const hero =
    !isSearch && page === 1
      ? html`<section class="hero">
          <p class="eyebrow">${t('site.kicker')}</p>
          <h1 class="hero-title">${s.site_title}</h1>
          ${s.tagline ? html`<p class="hero-tagline">${s.tagline}</p>` : ''}
          ${s.description ? html`<p class="hero-desc">${s.description}</p>` : ''}
          <form class="hero-search" role="search" data-search>
            <input type="search" name="q" placeholder="${t('common.searchPlaceholder')}" aria-label="${t('common.searchArticles')}">
            <button class="btn btn-primary" type="submit">${t('common.search')}</button>
          </form>
        </section>`
      : html`<section class="page-head">
          <p class="eyebrow">${isSearch ? t('common.search') : t('site.latest')}</p>
          <h1>${isSearch ? t('site.searchResults', { q }) : `${t('site.latest')} — ${t('common.page', { page: formatNumber(page, lang) })}`}</h1>
          <p class="muted">${t('common.articlesFound', { count: formatNumber(posts.total, lang) })}</p>
        </section>`;

  const topics =
    categories.items.length && !isSearch
      ? html`<section class="topics" aria-labelledby="topics-title">
          <h2 id="topics-title" class="section-kicker">${t('site.browseTopics')}</h2>
          <div class="topic-list">
            ${categories.items.map((c) => html`<a class="topic-chip" href="${categoryHref(c)}">${c.name}</a>`)}
          </div>
        </section>`
      : '';

  const listHeading =
    !isSearch && page === 1 && posts.items.length
      ? html`<div class="section-head"><h2 class="section-title">${t('site.latest')}</h2></div>`
      : '';

  const content = html`${hero}
    ${topics}
    <section class="posts-section">
      ${listHeading}
      ${postList(posts.items, cats, t, lang, page === 1 && !isSearch)}
      ${paginationHtml(page, totalPages, (p) => buildPath('/', { page: p > 1 ? p : undefined, q }), t, lang)}
    </section>`;

  const title = isSearch
    ? `${t('site.searchResults', { q })} | ${s.site_title}`
    : page > 1
      ? t('site.pageTitle', { page: formatNumber(page, lang), site: s.site_title })
      : `${s.site_title}${s.tagline ? ` | ${s.tagline}` : ''}`;
  const description = isSearch
    ? t('site.searchDesc', { q, site: s.site_title })
    : s.description || s.tagline || s.site_title;
  const seo: SeoMeta = {
    title,
    description,
    path: isSearch ? undefined : page > 1 ? `/?page=${page}` : '/',
    noindex: isSearch,
    type: 'website',
    jsonLd: isSearch
      ? undefined
      : [
          {
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            name: s.site_title,
            url: absoluteUrl('/', origin),
            description,
            inLanguage: locale.htmlLang,
            potentialAction: {
              '@type': 'SearchAction',
              target: { '@type': 'EntryPoint', urlTemplate: `${origin}/?q={search_term_string}` },
              'query-input': 'required name=search_term_string',
            },
          },
          ...(posts.items.length ? [itemListJsonLd(ctx, posts.items)] : []),
        ],
  };
  return { html: siteLayout(ctx, pages.items, content, { search: q }), seo };
}

export async function buildPostView(ctx: AppContext, slug: string): Promise<SiteView> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const locale = localeOf(lang);
  const [found, categories, pages] = await Promise.all([
    ctx.cms.listPosts({ slug, status: 'published', limit: 1 }),
    ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' }),
    ctx.cms.listPages({ status: 'published', limit: 50, sort: 'title', order: 'asc' }),
  ]);
  const post = found.items[0];
  if (!post) return buildNotFoundView(ctx, t('site.notFoundPost'), pages.items);

  const cats = new Map(categories.items.map((c) => [c.id, c]));
  const cat = post.category_id ? cats.get(post.category_id) : undefined;
  const date = post.published_at ?? post.created_at;
  const s = ctx.settings;
  const origin = siteOrigin(ctx);
  const postPath = `/post/${encodeURIComponent(post.slug)}`;
  const canonical = absoluteUrl(postPath, origin);

  // Related posts: same category first, then latest posts to fill the row.
  const related: Post[] = [];
  const seen = new Set([post.id]);
  const addRelated = (items: Post[]): void => {
    for (const item of items) {
      if (related.length >= 3) break;
      if (!seen.has(item.id)) {
        seen.add(item.id);
        related.push(item);
      }
    }
  };
  if (post.category_id) {
    const sameCat = await ctx.cms.listPosts({
      status: 'published',
      category_id: post.category_id,
      limit: 4,
      sort: 'published_at',
      order: 'desc',
    });
    addRelated(sameCat.items);
  }
  if (related.length < 3) {
    const latest = await ctx.cms.listPosts({ status: 'published', limit: 6, sort: 'published_at', order: 'desc' });
    addRelated(latest.items);
  }

  const { html: body, toc } = renderMarkdownWithToc(post.content);
  const crumbs = [
    { label: t('common.home'), href: buildPath('/'), name: t('common.home'), path: '/' },
    ...(cat
      ? [{ label: cat.name, href: categoryHref(cat), name: cat.name, path: `/category/${encodeURIComponent(cat.slug)}` }]
      : []),
    { label: post.title, name: post.title },
  ];
  const hasToc = toc.length >= 2;
  const modified = post.updated_at || date;

  const content = html`<div class="reading-progress" aria-hidden="true"><span></span></div>
    <article class="article">
      <div class="article-lead">
        ${breadcrumbsHtml(crumbs, t)}
        <header class="article-header">
          <div class="post-meta article-meta">
            ${cat ? html`<a class="post-cat" href="${categoryHref(cat)}">${cat.name}</a>` : ''}
            <time datetime="${date}">${formatDate(date, false, lang)}</time>
            <span class="dot" aria-hidden="true">·</span>
            <span>${readingTime(stripMarkdown(post.content), lang)}</span>
            ${modified && modified !== date
              ? html`<span class="dot" aria-hidden="true">·</span><span class="meta-updated">${t('common.updated', { date: formatDate(modified, false, lang) })}</span>`
              : ''}
          </div>
          <h1 class="article-title">${post.title}</h1>
          ${post.excerpt ? html`<p class="article-excerpt">${post.excerpt}</p>` : ''}
        </header>
      </div>
      ${post.featured_image
        ? html`<figure class="article-cover"><img src="${post.featured_image}" alt="${t('site.coverAlt', { title: post.title })}" loading="eager"></figure>`
        : ''}
      <div class="article-layout${hasToc ? ' has-toc' : ''}">
        ${tocHtml(toc, t)}
        <div class="article-body">
          <div class="prose">${raw(body)}</div>
          <footer class="article-footer">
            ${post.tags.length
              ? html`<div class="tag-list" aria-label="${t('common.tags')}">${post.tags.map((tag) => html`<a class="tag" href="${tagHref(tag)}">${tag}</a>`)}</div>`
              : ''}
            ${shareRow(canonical, post.title, t)}
            <p class="article-back"><a class="back-link" href="${buildPath('/')}"><span class="arrow arrow-prev" aria-hidden="true">→</span>${t('site.backToArticles')}</a></p>
          </footer>
        </div>
      </div>
    </article>
    ${related.length
      ? html`<section class="related" aria-label="${t('site.relatedAria')}">
          <div class="section-head"><h2 class="section-title">${t('site.related')}</h2></div>
          ${postGrid(related, cats, t, lang)}
        </section>`
      : ''}`;

  const description = (post.excerpt || truncate(stripMarkdown(post.content), 160)).trim();
  const image = post.featured_image || s.og_image || '';
  const published = date;
  const seo: SeoMeta = {
    title: `${post.title} | ${s.site_title}`,
    description,
    path: postPath,
    type: 'article',
    image,
    keywords: post.tags,
    publishedTime: published,
    modifiedTime: modified,
    section: cat?.name,
    tags: post.tags,
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        headline: post.title,
        description,
        ...(image ? { image: [absoluteUrl(image, origin)] } : {}),
        datePublished: published,
        dateModified: modified,
        inLanguage: locale.htmlLang,
        ...(cat ? { articleSection: cat.name } : {}),
        ...(post.tags.length ? { keywords: post.tags.join(', ') } : {}),
        author: { '@type': 'Organization', name: s.site_title, url: absoluteUrl('/', origin) },
        publisher: {
          '@type': 'Organization',
          name: s.site_title,
          ...(s.og_image ? { logo: { '@type': 'ImageObject', url: absoluteUrl(s.og_image, origin) } } : {}),
        },
        mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
      },
      breadcrumbJsonLd(
        ctx,
        crumbs.map((c) => ({ name: c.name, path: c.path })),
      ),
    ],
  };
  return { html: siteLayout(ctx, pages.items, content), seo };
}

export async function buildPageView(ctx: AppContext, slug: string): Promise<SiteView> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const locale = localeOf(lang);
  const pages = await ctx.cms.listPages({ status: 'published', limit: 100, sort: 'title', order: 'asc' });
  const page = pages.items.find((p) => p.slug === slug);
  if (!page) return buildNotFoundView(ctx, t('site.notFoundPage'), pages.items);

  const s = ctx.settings;
  const origin = siteOrigin(ctx);
  const pagePath = `/page/${encodeURIComponent(page.slug)}`;
  const { html: body, toc } = renderMarkdownWithToc(page.content);
  const crumbs = [
    { label: t('common.home'), href: buildPath('/'), name: t('common.home'), path: '/' },
    { label: page.title, name: page.title },
  ];
  const date = page.published_at ?? page.created_at;
  const hasToc = toc.length >= 2;
  const content = html`<article class="article article--page">
      <div class="article-lead">
        ${breadcrumbsHtml(crumbs, t)}
        <header class="article-header">
          <div class="post-meta article-meta">
            <span>${t('site.pageType')}</span>
            <span class="dot" aria-hidden="true">·</span>
            <time datetime="${date}">${formatDate(date, false, lang)}</time>
          </div>
          <h1 class="article-title">${page.title}</h1>
        </header>
      </div>
      <div class="article-layout${hasToc ? ' has-toc' : ''}">
        ${tocHtml(toc, t)}
        <div class="article-body">
          <div class="prose">${raw(body)}</div>
          <footer class="article-footer">
            <p class="article-back"><a class="back-link" href="${buildPath('/')}"><span class="arrow arrow-prev" aria-hidden="true">→</span>${t('common.backHome')}</a></p>
          </footer>
        </div>
      </div>
    </article>`;

  const description = truncate(stripMarkdown(page.content), 160) || s.description || s.tagline;
  const seo: SeoMeta = {
    title: `${page.title} | ${s.site_title}`,
    description,
    path: pagePath,
    type: 'website',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: page.title,
        description,
        url: absoluteUrl(pagePath, origin),
        inLanguage: locale.htmlLang,
        dateModified: page.updated_at || page.published_at || page.created_at,
        isPartOf: { '@type': 'WebSite', name: s.site_title, url: absoluteUrl('/', origin) },
      },
      breadcrumbJsonLd(ctx, crumbs.map((c) => ({ name: c.name, path: c.path }))),
    ],
  };
  return { html: siteLayout(ctx, pages.items, content), seo };
}

export async function buildCategoryView(ctx: AppContext, slug: string, route: ParsedRoute): Promise<SiteView> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const locale = localeOf(lang);
  const page = Math.max(1, Number.parseInt(route.query.get('page') ?? '1', 10) || 1);
  const [found, categories, pages] = await Promise.all([
    ctx.cms.listCategories({ slug, limit: 1 }),
    ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' }),
    ctx.cms.listPages({ status: 'published', limit: 50, sort: 'title', order: 'asc' }),
  ]);
  const category = found.items[0];
  if (!category) return buildNotFoundView(ctx, t('site.notFoundCategory'), pages.items);

  const posts = await ctx.cms.listPosts({
    status: 'published',
    category_id: category.id,
    limit: PER_PAGE,
    offset: (page - 1) * PER_PAGE,
    sort: 'published_at',
    order: 'desc',
  });
  const cats = new Map(categories.items.map((c) => [c.id, c]));
  const totalPages = Math.max(1, Math.ceil(posts.total / PER_PAGE));
  const s = ctx.settings;
  const origin = siteOrigin(ctx);
  const baseRoute = `/category/${encodeURIComponent(category.slug)}`;
  const routePath = page > 1 ? `${baseRoute}?page=${page}` : baseRoute;
  const crumbs = [
    { label: t('common.home'), href: buildPath('/'), name: t('common.home'), path: '/' },
    { label: category.name, name: category.name },
  ];

  const content = html`<section class="page-head category-header">
      ${breadcrumbsHtml(crumbs, t)}
      <p class="eyebrow">${t('common.category')}</p>
      <h1>${category.name}</h1>
      ${category.description ? html`<p class="page-head-desc muted">${category.description}</p>` : ''}
      <p class="muted">${t('common.articles', { count: formatNumber(posts.total, lang) })}</p>
    </section>
    <section class="posts-section">
      ${postList(posts.items, cats, t, lang)}
      ${paginationHtml(page, totalPages, (p) => buildPath(baseRoute, { page: p > 1 ? p : undefined }), t, lang)}
    </section>`;

  const description = category.description || t('site.categoryDesc', { name: category.name, site: s.site_title });
  const title =
    page > 1
      ? t('site.categoryTitle', { name: category.name, page: formatNumber(page, lang), site: s.site_title })
      : `${category.name} | ${s.site_title}`;
  const seo: SeoMeta = {
    title,
    description,
    path: routePath,
    type: 'website',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: category.name,
        description,
        url: absoluteUrl(routePath, origin),
        inLanguage: locale.htmlLang,
        isPartOf: { '@type': 'WebSite', name: s.site_title, url: absoluteUrl('/', origin) },
      },
      breadcrumbJsonLd(ctx, crumbs.map((c) => ({ name: c.name, path: c.path }))),
      ...(posts.items.length ? [itemListJsonLd(ctx, posts.items)] : []),
    ],
  };
  return { html: siteLayout(ctx, pages.items, content), seo };
}

export async function buildTagView(ctx: AppContext, tag: string, route: ParsedRoute): Promise<SiteView> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const locale = localeOf(lang);
  const page = Math.max(1, Number.parseInt(route.query.get('page') ?? '1', 10) || 1);
  const [posts, categories, pages] = await Promise.all([
    ctx.cms.listPosts({
      status: 'published',
      tag,
      limit: PER_PAGE,
      offset: (page - 1) * PER_PAGE,
      sort: 'published_at',
      order: 'desc',
    }),
    ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' }),
    ctx.cms.listPages({ status: 'published', limit: 50, sort: 'title', order: 'asc' }),
  ]);
  if (!tag || posts.total === 0) {
    return buildNotFoundView(ctx, t('site.notFoundTag'), pages.items);
  }
  const cats = new Map(categories.items.map((c) => [c.id, c]));
  const totalPages = Math.max(1, Math.ceil(posts.total / PER_PAGE));
  const s = ctx.settings;
  const origin = siteOrigin(ctx);
  const baseRoute = `/tag/${encodeURIComponent(tag)}`;
  const routePath = page > 1 ? `${baseRoute}?page=${page}` : baseRoute;
  const crumbTag = t('site.tagCrumb', { tag });
  const crumbs = [
    { label: t('common.home'), href: buildPath('/'), name: t('common.home'), path: '/' },
    { label: crumbTag, name: crumbTag },
  ];

  const content = html`<section class="page-head category-header">
      ${breadcrumbsHtml(crumbs, t)}
      <p class="eyebrow">${t('common.tag')}</p>
      <h1># ${tag}</h1>
      <p class="muted">${t('site.tagCount', { count: formatNumber(posts.total, lang), tag })}</p>
    </section>
    <section class="posts-section">
      ${postList(posts.items, cats, t, lang)}
      ${paginationHtml(page, totalPages, (p) => buildPath(baseRoute, { page: p > 1 ? p : undefined }), t, lang)}
    </section>`;

  const description = t('site.tagDesc', { tag, site: s.site_title });
  const title =
    page > 1
      ? t('site.tagTitle', { tag, page: formatNumber(page, lang), site: s.site_title })
      : `${crumbTag} | ${s.site_title}`;
  const seo: SeoMeta = {
    title,
    description,
    path: routePath,
    type: 'website',
    keywords: [tag],
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: crumbTag,
        description,
        url: absoluteUrl(routePath, origin),
        inLanguage: locale.htmlLang,
        isPartOf: { '@type': 'WebSite', name: s.site_title, url: absoluteUrl('/', origin) },
      },
      breadcrumbJsonLd(ctx, crumbs.map((c) => ({ name: c.name, path: c.path }))),
      ...(posts.items.length ? [itemListJsonLd(ctx, posts.items)] : []),
    ],
  };
  return { html: siteLayout(ctx, pages.items, content), seo };
}

export async function buildNotFoundView(
  ctx: AppContext,
  message?: string,
  knownPages?: Page[],
): Promise<SiteView> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  let pages = knownPages;
  if (!pages) {
    try {
      pages = (await ctx.cms.listPages({ status: 'published', limit: 50, sort: 'title', order: 'asc' })).items;
    } catch {
      pages = [];
    }
  }
  const body = message || t('site.notFoundTitle');
  const content = html`<div class="empty-state not-found">
    <p class="not-found-code">${t('site.notFoundCode')}</p>
    <h1 class="not-found-title">${t('site.notFoundTitle')}</h1>
    <p class="muted">${body}</p>
    <a class="btn btn-primary" href="${buildPath('/')}">${t('common.backHome')}</a>
  </div>`;
  return {
    html: siteLayout(ctx, pages, content),
    seo: {
      title: t('site.notFoundSeo', { site: ctx.settings.site_title }),
      description: body,
      noindex: true,
    },
  };
}

// ── SPA renderers ───────────────────────────────────────────────────────────

function applyView(root: HTMLElement, ctx: AppContext, view: SiteView): void {
  setHtml(root, view.html);
  ctx.setSeo(view.seo);
  bindSite(root, ctx);
}

export async function renderHome(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  applyView(root, ctx, await buildHomeView(ctx, route));
}

export async function renderPost(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  applyView(root, ctx, await buildPostView(ctx, route.segments[1] ?? ''));
}

export async function renderStaticPage(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  applyView(root, ctx, await buildPageView(ctx, route.segments[1] ?? ''));
}

export async function renderCategory(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  applyView(root, ctx, await buildCategoryView(ctx, route.segments[1] ?? '', route));
}

export async function renderTag(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  applyView(root, ctx, await buildTagView(ctx, route.segments[1] ?? '', route));
}

export async function renderNotFound(root: HTMLElement, ctx: AppContext, message?: string): Promise<void> {
  applyView(root, ctx, await buildNotFoundView(ctx, message));
}
