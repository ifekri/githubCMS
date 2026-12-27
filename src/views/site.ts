import type { AppContext } from '../context.ts';
import { formatDate, readingTime, stripMarkdown, truncate } from '../lib/format.ts';
import { html, raw, setHtml, type SafeHtml } from '../lib/html.ts';
import { renderMarkdown } from '../lib/markdown.ts';
import { buildHash, type ParsedRoute } from '../lib/router.ts';
import type { Category, Page, Post } from '../types.ts';
import { faNum, paginationHtml } from './components.ts';

const PER_PAGE = 6;

const postHref = (post: Pick<Post, 'slug'>): string => buildHash(`/post/${encodeURIComponent(post.slug)}`);
const pageHref = (page: Pick<Page, 'slug'>): string => buildHash(`/page/${encodeURIComponent(page.slug)}`);
const categoryHref = (cat: Pick<Category, 'slug'>): string => buildHash(`/category/${encodeURIComponent(cat.slug)}`);

function siteLayout(
  ctx: AppContext,
  pages: Page[],
  content: SafeHtml,
  opts: { title?: string; description?: string; search?: string } = {},
): SafeHtml {
  const s = ctx.settings;
  ctx.setTitle(opts.title);
  const navPages = pages.slice(0, 6);
  return html`<div class="site">
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="#/">
          <span class="brand-mark">${s.site_title.slice(0, 1)}</span>
          <span class="brand-text">${s.site_title}</span>
        </a>
        <nav class="site-nav" aria-label="منوی اصلی">
          <a href="#/">خانه</a>
          ${navPages.map((p) => html`<a href="${pageHref(p)}">${p.title}</a>`)}
        </nav>
        <div class="header-actions">
          <form class="header-search" role="search" data-search>
            <input type="search" name="q" placeholder="جستجو…" value="${opts.search ?? ''}" aria-label="جستجو در نوشته‌ها">
            <button class="btn btn-sm btn-ghost" type="submit">جستجو</button>
          </form>
          <a class="btn btn-sm btn-outline" href="#/admin">مدیریت</a>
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
        ${navPages.length
          ? html`<nav class="footer-links" aria-label="برگه‌ها">${navPages.map((p) => html`<a href="${pageHref(p)}">${p.title}</a>`)}</nav>`
          : ''}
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
      ctx.navigate(buildHash('/', { q }));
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

export async function renderHome(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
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
        ${paginationHtml(page, totalPages, (p) => buildHash('/', { page: p > 1 ? p : undefined, q }))}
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

  setHtml(root, siteLayout(ctx, pages.items, content, { search: q }));
  bindSite(root, ctx);
}

export async function renderPost(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  const slug = route.segments[1] ?? '';
  const [found, categories, pages] = await Promise.all([
    ctx.cms.listPosts({ slug, status: 'published', limit: 1 }),
    ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' }),
    ctx.cms.listPages({ status: 'published', limit: 50, sort: 'title', order: 'asc' }),
  ]);
  const post = found.items[0];
  if (!post) {
    await renderNotFound(root, ctx, 'نوشته مورد نظر یافت نشد یا هنوز منتشر نشده است.');
    return;
  }
  const cats = new Map(categories.items.map((c) => [c.id, c]));
  const cat = post.category_id ? cats.get(post.category_id) : undefined;
  const date = post.published_at ?? post.created_at;

  const content = html`<article class="article card">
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
      <div class="prose">${raw(renderMarkdown(post.content))}</div>
      ${post.tags.length ? html`<footer class="article-footer"><div class="tag-list">${post.tags.map((t) => html`<span class="tag"># ${t}</span>`)}</div></footer>` : ''}
    </article>
    <p class="back-row"><a class="btn btn-ghost" href="#/">بازگشت به صفحه اصلی</a></p>`;

  setHtml(root, siteLayout(ctx, pages.items, content, { title: post.title, description: post.excerpt }));
  bindSite(root, ctx);
}

export async function renderStaticPage(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  const slug = route.segments[1] ?? '';
  const pages = await ctx.cms.listPages({ status: 'published', limit: 100, sort: 'title', order: 'asc' });
  const page = pages.items.find((p) => p.slug === slug);
  if (!page) {
    await renderNotFound(root, ctx, 'برگه مورد نظر یافت نشد یا هنوز منتشر نشده است.');
    return;
  }
  const content = html`<article class="article card">
      <header class="article-header">
        <div class="post-meta"><time datetime="${page.published_at ?? page.created_at}">${formatDate(page.published_at ?? page.created_at)}</time></div>
        <h1 class="article-title">${page.title}</h1>
      </header>
      <div class="prose">${raw(renderMarkdown(page.content))}</div>
    </article>
    <p class="back-row"><a class="btn btn-ghost" href="#/">بازگشت به صفحه اصلی</a></p>`;
  setHtml(root, siteLayout(ctx, pages.items, content, { title: page.title }));
  bindSite(root, ctx);
}

export async function renderCategory(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  const slug = route.segments[1] ?? '';
  const page = Math.max(1, Number.parseInt(route.query.get('page') ?? '1', 10) || 1);
  const [found, categories, pages] = await Promise.all([
    ctx.cms.listCategories({ slug, limit: 1 }),
    ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' }),
    ctx.cms.listPages({ status: 'published', limit: 50, sort: 'title', order: 'asc' }),
  ]);
  const category = found.items[0];
  if (!category) {
    await renderNotFound(root, ctx, 'دسته‌بندی مورد نظر یافت نشد.');
    return;
  }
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

  const content = html`<section class="category-header card">
      <span class="badge badge-soft">دسته‌بندی</span>
      <h1>${category.name}</h1>
      ${category.description ? html`<p class="muted">${category.description}</p>` : ''}
      <p class="muted">${faNum(posts.total)} نوشته</p>
    </section>
    ${postsGrid(posts.items, cats)}
    ${paginationHtml(page, totalPages, (p) => buildHash(`/category/${encodeURIComponent(category.slug)}`, { page: p > 1 ? p : undefined }))}`;

  setHtml(root, siteLayout(ctx, pages.items, content, { title: category.name, description: category.description }));
  bindSite(root, ctx);
}

export async function renderNotFound(root: HTMLElement, ctx: AppContext, message = 'صفحه مورد نظر یافت نشد.'): Promise<void> {
  let pages: Page[] = [];
  try {
    pages = (await ctx.cms.listPages({ status: 'published', limit: 50, sort: 'title', order: 'asc' })).items;
  } catch {
    // still show the 404 even if the API is unreachable
  }
  const content = html`<div class="empty-state not-found">
    <p class="not-found-code">۴۰۴</p>
    <p class="empty-title">${message}</p>
    <a class="btn btn-primary" href="#/">بازگشت به صفحه اصلی</a>
  </div>`;
  setHtml(root, siteLayout(ctx, pages, content, { title: 'یافت نشد' }));
  bindSite(root, ctx);
}
