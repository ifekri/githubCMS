import type { AppContext } from '../context.ts';
import { copyText } from '../lib/clipboard.ts';
import { formatDate, readingTime, stripMarkdown, truncate } from '../lib/format.ts';
import { html, raw, setHtml, type SafeHtml } from '../lib/html.ts';
import { renderMarkdownWithToc } from '../lib/markdown.ts';
import { buildPath, routeWithQuery, type ParsedRoute } from '../lib/router.ts';
import { absoluteUrl, resolveSiteUrl, type SeoMeta } from '../lib/seo.ts';
import { toast } from '../lib/toast.ts';
import type { Category, Page, Post } from '../types.ts';
import { faNum, paginationHtml } from './components.ts';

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

function breadcrumbsHtml(items: Array<{ label: string; href?: string }>): SafeHtml {
  return html`<nav class="breadcrumbs" aria-label="مسیر صفحه">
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

function siteLayout(
  ctx: AppContext,
  pages: Page[],
  content: SafeHtml,
  opts: { search?: string } = {},
): SafeHtml {
  const s = ctx.settings;
  const navPages = pages.slice(0, 6);
  return html`<div class="site">
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="${buildPath('/')}">
          <span class="brand-mark">${s.site_title.slice(0, 1)}</span>
          <span class="brand-text">${s.site_title}</span>
        </a>
        <nav class="site-nav" aria-label="منوی اصلی">
          <a href="${buildPath('/')}">خانه</a>
          ${navPages.map((p) => html`<a href="${pageHref(p)}">${p.title}</a>`)}
        </nav>
        <div class="header-actions">
          <form class="header-search" role="search" data-search>
            <input type="search" name="q" placeholder="جستجو…" value="${opts.search ?? ''}" aria-label="جستجو در نوشته‌ها">
            <button class="btn btn-sm btn-ghost" type="submit">جستجو</button>
          </form>
        </div>
      </div>
    </header>
    <main class="container site-main">${content}</main>
    <footer class="site-footer">
      <div class="container footer-inner">
        <div>
          <strong>${s.site_title}</strong>
          ${s.tagline ? html`<p class="muted">${s.tagline}</p>` : ''}
        </div>
        <nav class="footer-links" aria-label="پیوندهای پابرگ">
          ${navPages.map((p) => html`<a href="${pageHref(p)}">${p.title}</a>`)}
          <a href="${buildPath('/rss.xml')}">خوراک RSS</a>
        </nav>
        <p class="muted footer-note">${s.footer_text || `© ${new Date().getFullYear()} ${s.site_title}`}</p>
      </div>
    </footer>
  </div>`;
}

function bindSite(root: HTMLElement, ctx: AppContext): void {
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
        toast('پیوند کپی شد');
      } catch {
        toast('کپی پیوند ناموفق بود', 'error');
      }
    });
  });
}

function postCard(post: Post, cats: Map<string, Category>): SafeHtml {
  const cat = post.category_id ? cats.get(post.category_id) : undefined;
  const excerpt = post.excerpt || truncate(stripMarkdown(post.content), 150);
  return html`<article class="post-card">
    ${post.featured_image
      ? html`<a class="post-card-media" href="${postHref(post)}" tabindex="-1" aria-hidden="true"><img src="${post.featured_image}" alt="" loading="lazy"></a>`
      : ''}
    <div class="post-card-body">
      <div class="post-meta">
        ${cat ? html`<a class="badge badge-soft" href="${categoryHref(cat)}">${cat.name}</a>` : ''}
        <time datetime="${post.published_at ?? post.created_at}">${formatDate(post.published_at ?? post.created_at)}</time>
        <span class="muted">·</span>
        <span class="muted">${readingTime(stripMarkdown(post.content))}</span>
      </div>
      <h2 class="post-card-title"><a href="${postHref(post)}">${post.title}</a></h2>
      ${excerpt ? html`<p class="post-card-excerpt">${excerpt}</p>` : ''}
      <a class="read-more" href="${postHref(post)}">ادامه مطلب</a>
    </div>
  </article>`;
}

function postsGrid(posts: Post[], cats: Map<string, Category>): SafeHtml {
  if (!posts.length) {
    return html`<div class="empty-state">
      <p class="empty-title">نوشته‌ای برای نمایش نیست</p>
      <p class="muted">هنوز مطلبی منتشر نشده یا با جستجوی شما تطابقی پیدا نشد.</p>
    </div>`;
  }
  return html`<div class="post-grid">${posts.map((p) => postCard(p, cats))}</div>`;
}

function tocHtml(toc: ReturnType<typeof renderMarkdownWithToc>['toc']): SafeHtml {
  if (toc.length < 2) return raw('');
  return html`<nav class="toc card" aria-label="فهرست مطالب">
    <h2 class="toc-title">فهرست مطالب</h2>
    <ol>
      ${toc.map(
        (item) =>
          html`<li class="toc-l${item.level}"><a href="#${item.id}">${item.text}</a></li>`,
      )}
    </ol>
  </nav>`;
}

function shareRow(url: string, title: string): SafeHtml {
  const encodedUrl = encodeURIComponent(url);
  const encodedTitle = encodeURIComponent(title);
  return html`<div class="share-row">
    <span class="muted">اشتراک‌گذاری:</span>
    <a class="btn btn-sm btn-outline" href="https://t.me/share/url?url=${encodedUrl}&text=${encodedTitle}" target="_blank" rel="noopener noreferrer">تلگرام</a>
    <a class="btn btn-sm btn-outline" href="https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}" target="_blank" rel="noopener noreferrer">X</a>
    <a class="btn btn-sm btn-outline" href="https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}" target="_blank" rel="noopener noreferrer">واتساپ</a>
    <a class="btn btn-sm btn-outline" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}" target="_blank" rel="noopener noreferrer">لینکدین</a>
    <button class="btn btn-sm btn-outline" type="button" data-copy-link>کپی پیوند</button>
  </div>`;
}

// ── Pure view builders (shared by the SPA and the build-time prerenderer) ────

export async function buildHomeView(ctx: AppContext, route: ParsedRoute): Promise<SiteView> {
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
    !q && page === 1
      ? html`<section class="hero">
          <h1>${s.site_title}</h1>
          ${s.tagline ? html`<p class="hero-tagline">${s.tagline}</p>` : ''}
          ${s.description ? html`<p class="hero-desc">${s.description}</p>` : ''}
          <form class="hero-search" role="search" data-search>
            <input type="search" name="q" placeholder="جستجو در نوشته‌ها…" aria-label="جستجو">
            <button class="btn btn-primary" type="submit">جستجو</button>
          </form>
        </section>`
      : html`<section class="search-summary">
          <h1>${q ? html`نتایج جستجو برای «${q}»` : html`آخرین نوشته‌ها`}</h1>
          <p class="muted">${faNum(posts.total)} نوشته یافت شد</p>
        </section>`;

  const content = html`${hero}
    <div class="home-layout">
      <div class="home-main">
        ${postsGrid(posts.items, cats)}
        ${paginationHtml(page, totalPages, (p) => buildPath('/', { page: p > 1 ? p : undefined, q }))}
      </div>
      <aside class="home-aside">
        ${categories.items.length
          ? html`<section class="card aside-card">
              <h2 class="aside-title">دسته‌بندی‌ها</h2>
              <ul class="category-list">
                ${categories.items.map((c) => html`<li><a href="${categoryHref(c)}">${c.name}</a></li>`)}
              </ul>
            </section>`
          : ''}
      </aside>
    </div>`;

  const title = isSearch
    ? `نتایج جستجو برای «${q}» | ${s.site_title}`
    : page > 1
      ? `صفحه ${faNum(page)} | ${s.site_title}`
      : `${s.site_title}${s.tagline ? ` | ${s.tagline}` : ''}`;
  const description = isSearch
    ? `نتایج جستجو برای «${q}» در ${s.site_title}`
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
            inLanguage: 'fa-IR',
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
  const [found, categories, pages] = await Promise.all([
    ctx.cms.listPosts({ slug, status: 'published', limit: 1 }),
    ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' }),
    ctx.cms.listPages({ status: 'published', limit: 50, sort: 'title', order: 'asc' }),
  ]);
  const post = found.items[0];
  if (!post) return buildNotFoundView(ctx, 'نوشته مورد نظر یافت نشد یا هنوز منتشر نشده است.', pages.items);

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
    { label: 'خانه', href: buildPath('/'), name: 'خانه', path: '/' },
    ...(cat
      ? [{ label: cat.name, href: categoryHref(cat), name: cat.name, path: `/category/${encodeURIComponent(cat.slug)}` }]
      : []),
    { label: post.title, name: post.title },
  ];

  const content = html`<article class="article card">
      ${breadcrumbsHtml(crumbs)}
      <header class="article-header">
        <div class="post-meta">
          ${cat ? html`<a class="badge badge-soft" href="${categoryHref(cat)}">${cat.name}</a>` : ''}
          <time datetime="${date}">${formatDate(date)}</time>
          <span class="muted">·</span>
          <span class="muted">${readingTime(stripMarkdown(post.content))}</span>
        </div>
        <h1 class="article-title">${post.title}</h1>
        ${post.excerpt ? html`<p class="article-excerpt">${post.excerpt}</p>` : ''}
      </header>
      ${post.featured_image ? html`<img class="article-cover" src="${post.featured_image}" alt="${post.title}" loading="lazy">` : ''}
      ${tocHtml(toc)}
      <div class="prose">${raw(body)}</div>
      <footer class="article-footer">
        ${post.tags.length ? html`<div class="tag-list">${post.tags.map((t) => html`<a class="tag" href="${tagHref(t)}"># ${t}</a>`)}</div>` : ''}
        ${shareRow(canonical, post.title)}
      </footer>
    </article>
    ${related.length
      ? html`<section class="related" aria-label="نوشته‌های مرتبط">
          <h2 class="section-title">نوشته‌های مرتبط</h2>
          ${postsGrid(related, cats)}
        </section>`
      : ''}
    <p class="back-row"><a class="btn btn-ghost" href="${buildPath('/')}">بازگشت به صفحه اصلی</a></p>`;

  const description = (post.excerpt || truncate(stripMarkdown(post.content), 160)).trim();
  const image = post.featured_image || s.og_image || '';
  const published = date;
  const modified = post.updated_at || date;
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
        inLanguage: 'fa-IR',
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
  const pages = await ctx.cms.listPages({ status: 'published', limit: 100, sort: 'title', order: 'asc' });
  const page = pages.items.find((p) => p.slug === slug);
  if (!page) return buildNotFoundView(ctx, 'برگه مورد نظر یافت نشد یا هنوز منتشر نشده است.', pages.items);

  const s = ctx.settings;
  const origin = siteOrigin(ctx);
  const pagePath = `/page/${encodeURIComponent(page.slug)}`;
  const { html: body, toc } = renderMarkdownWithToc(page.content);
  const crumbs = [
    { label: 'خانه', href: buildPath('/'), name: 'خانه', path: '/' },
    { label: page.title, name: page.title },
  ];
  const content = html`<article class="article card">
      ${breadcrumbsHtml(crumbs)}
      <header class="article-header">
        <div class="post-meta"><time datetime="${page.published_at ?? page.created_at}">${formatDate(page.published_at ?? page.created_at)}</time></div>
        <h1 class="article-title">${page.title}</h1>
      </header>
      ${tocHtml(toc)}
      <div class="prose">${raw(body)}</div>
    </article>
    <p class="back-row"><a class="btn btn-ghost" href="${buildPath('/')}">بازگشت به صفحه اصلی</a></p>`;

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
        inLanguage: 'fa-IR',
        dateModified: page.updated_at || page.published_at || page.created_at,
        isPartOf: { '@type': 'WebSite', name: s.site_title, url: absoluteUrl('/', origin) },
      },
      breadcrumbJsonLd(ctx, crumbs.map((c) => ({ name: c.name, path: c.path }))),
    ],
  };
  return { html: siteLayout(ctx, pages.items, content), seo };
}

export async function buildCategoryView(ctx: AppContext, slug: string, route: ParsedRoute): Promise<SiteView> {
  const page = Math.max(1, Number.parseInt(route.query.get('page') ?? '1', 10) || 1);
  const [found, categories, pages] = await Promise.all([
    ctx.cms.listCategories({ slug, limit: 1 }),
    ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' }),
    ctx.cms.listPages({ status: 'published', limit: 50, sort: 'title', order: 'asc' }),
  ]);
  const category = found.items[0];
  if (!category) return buildNotFoundView(ctx, 'دسته‌بندی مورد نظر یافت نشد.', pages.items);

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
    { label: 'خانه', href: buildPath('/'), name: 'خانه', path: '/' },
    { label: category.name, name: category.name },
  ];

  const content = html`<section class="category-header card">
      ${breadcrumbsHtml(crumbs)}
      <span class="badge badge-soft">دسته‌بندی</span>
      <h1>${category.name}</h1>
      ${category.description ? html`<p class="muted">${category.description}</p>` : ''}
      <p class="muted">${faNum(posts.total)} نوشته</p>
    </section>
    ${postsGrid(posts.items, cats)}
    ${paginationHtml(page, totalPages, (p) => buildPath(baseRoute, { page: p > 1 ? p : undefined }))}`;

  const description =
    category.description || `همه نوشته‌های دسته «${category.name}» در ${s.site_title}`;
  const title =
    page > 1 ? `${category.name} — صفحه ${faNum(page)} | ${s.site_title}` : `${category.name} | ${s.site_title}`;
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
        inLanguage: 'fa-IR',
        isPartOf: { '@type': 'WebSite', name: s.site_title, url: absoluteUrl('/', origin) },
      },
      breadcrumbJsonLd(ctx, crumbs.map((c) => ({ name: c.name, path: c.path }))),
      ...(posts.items.length ? [itemListJsonLd(ctx, posts.items)] : []),
    ],
  };
  return { html: siteLayout(ctx, pages.items, content), seo };
}

export async function buildTagView(ctx: AppContext, tag: string, route: ParsedRoute): Promise<SiteView> {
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
    return buildNotFoundView(ctx, 'برچسب مورد نظر یافت نشد یا نوشته‌ای ندارد.', pages.items);
  }
  const cats = new Map(categories.items.map((c) => [c.id, c]));
  const totalPages = Math.max(1, Math.ceil(posts.total / PER_PAGE));
  const s = ctx.settings;
  const origin = siteOrigin(ctx);
  const baseRoute = `/tag/${encodeURIComponent(tag)}`;
  const routePath = page > 1 ? `${baseRoute}?page=${page}` : baseRoute;
  const crumbs = [
    { label: 'خانه', href: buildPath('/'), name: 'خانه', path: '/' },
    { label: `برچسب ${tag}`, name: `برچسب ${tag}` },
  ];

  const content = html`<section class="category-header card">
      ${breadcrumbsHtml(crumbs)}
      <span class="badge badge-soft">برچسب</span>
      <h1># ${tag}</h1>
      <p class="muted">${faNum(posts.total)} نوشته با این برچسب</p>
    </section>
    ${postsGrid(posts.items, cats)}
    ${paginationHtml(page, totalPages, (p) => buildPath(baseRoute, { page: p > 1 ? p : undefined }))}`;

  const description = `نوشته‌های برچسب «${tag}» در ${s.site_title}`;
  const title = page > 1 ? `برچسب ${tag} — صفحه ${faNum(page)} | ${s.site_title}` : `برچسب ${tag} | ${s.site_title}`;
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
        name: `برچسب ${tag}`,
        description,
        url: absoluteUrl(routePath, origin),
        inLanguage: 'fa-IR',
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
  message = 'صفحه مورد نظر یافت نشد.',
  knownPages?: Page[],
): Promise<SiteView> {
  let pages = knownPages;
  if (!pages) {
    try {
      pages = (await ctx.cms.listPages({ status: 'published', limit: 50, sort: 'title', order: 'asc' })).items;
    } catch {
      pages = [];
    }
  }
  const content = html`<div class="empty-state not-found">
    <p class="not-found-code">۴۰۴</p>
    <p class="empty-title">${message}</p>
    <a class="btn btn-primary" href="${buildPath('/')}">بازگشت به صفحه اصلی</a>
  </div>`;
  return {
    html: siteLayout(ctx, pages, content),
    seo: {
      title: `یافت نشد | ${ctx.settings.site_title}`,
      description: message,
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
