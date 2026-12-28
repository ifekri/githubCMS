import type { AppContext } from '../context.ts';
import { formatDate, formatNumber, parseTags } from '../lib/format.ts';
import { bindSubmit, fieldValue } from '../lib/forms.ts';
import { html, raw, setHtml, type SafeHtml } from '../lib/html.ts';
import { langOf, translator, type Translator } from '../lib/i18n.ts';
import { renderMarkdown } from '../lib/markdown.ts';
import { buildPath, routeWithQuery, type ParsedRoute } from '../lib/router.ts';
import { slugify } from '../lib/slug.ts';
import { toast } from '../lib/toast.ts';
import type { Page, PageInput, Post, PostInput, Status } from '../types.ts';
import { adminLayout, bindAdminChrome } from './admin.ts';
import { emptyState, paginationHtml, statusBadge } from './components.ts';

const PER_PAGE = 10;

function parseStatus(value: string | null): Status | undefined {
  return value === 'draft' || value === 'published' ? value : undefined;
}

function parsePage(value: string | null): number {
  return Math.max(1, Number.parseInt(value ?? '1', 10) || 1);
}

function statusTabs(basePath: string, current: Status | undefined, q: string, t: Translator): SafeHtml {
  const tabs: Array<{ value: Status | undefined; label: string }> = [
    { value: undefined, label: t('admin.statusAll') },
    { value: 'published', label: t('admin.published') },
    { value: 'draft', label: t('admin.draft') },
  ];
  return html`<nav class="tabs" aria-label="${t('admin.statusFilter')}">
    ${tabs.map(
      (tab) =>
        html`<a class="tab ${tab.value === current ? 'active' : ''}" href="${buildPath(basePath, { status: tab.value, q })}">${tab.label}</a>`,
    )}
  </nav>`;
}

function bindListControls(
  root: HTMLElement,
  ctx: AppContext,
  opts: { basePath: string; status?: Status; q: string; onDelete: (id: string, title: string, button: HTMLButtonElement) => Promise<void> },
): void {
  const t = translator(langOf(ctx.settings));
  const form = root.querySelector<HTMLFormElement>('form[data-list-search]');
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const q = fieldValue(form, 'q').trim();
    ctx.navigate(routeWithQuery(opts.basePath, { status: opts.status, q }));
  });
  root.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delete;
      const title = btn.dataset.title ?? '';
      if (!id || btn.disabled) return;
      if (!window.confirm(t('admin.confirmDelete', { title }))) return;
      btn.disabled = true;
      try {
        await opts.onDelete(id, title, btn);
      } catch (err) {
        btn.disabled = false;
        toast(err instanceof Error ? err.message : t('admin.deleteFailed'), 'error');
      }
    });
  });
}

// ── Posts ───────────────────────────────────────────────────────────────────

export async function renderPostList(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const status = parseStatus(route.query.get('status'));
  const q = route.query.get('q')?.trim() ?? '';
  const page = parsePage(route.query.get('page'));
  const [posts, categories] = await Promise.all([
    ctx.cms.listPosts({ status, q, limit: PER_PAGE, offset: (page - 1) * PER_PAGE }),
    ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' }),
  ]);
  const cats = new Map(categories.items.map((c) => [c.id, c]));
  const totalPages = Math.max(1, Math.ceil(posts.total / PER_PAGE));

  const table = posts.items.length
    ? html`<div class="table-wrap">
        <table class="table">
          <thead><tr><th>${t('admin.title')}</th><th>${t('admin.category')}</th><th>${t('admin.status')}</th><th>${t('admin.updated')}</th><th><span class="sr-only">${t('admin.actions')}</span></th></tr></thead>
          <tbody>
            ${posts.items.map((p) => {
              const cat = p.category_id ? cats.get(p.category_id) : undefined;
              return html`<tr>
                <td>
                  <a class="table-title" href="${buildPath(`/admin/posts/${p.id}`)}">${p.title}</a>
                  <div class="table-sub muted" dir="ltr">/${p.slug}</div>
                </td>
                <td>${cat ? cat.name : html`<span class="muted">—</span>`}</td>
                <td>${statusBadge(p.status, t)}</td>
                <td class="muted nowrap">${formatDate(p.updated_at, false, lang)}</td>
                <td class="cell-actions">
                  <a class="btn btn-sm btn-outline" href="${buildPath(`/admin/posts/${p.id}`)}">${t('admin.edit')}</a>
                  ${p.status === 'published'
                    ? html`<a class="btn btn-sm btn-ghost" href="${buildPath(`/post/${encodeURIComponent(p.slug)}`)}" target="_blank" rel="noopener">${t('admin.view')}</a>`
                    : ''}
                  <button class="btn btn-sm btn-danger-ghost" type="button" data-delete="${p.id}" data-title="${p.title}">${t('admin.delete')}</button>
                </td>
              </tr>`;
            })}
          </tbody>
        </table>
      </div>`
    : emptyState(
        q || status ? t('admin.noResultsTitle') : t('admin.postsEmptyTitle'),
        q || status ? t('admin.noResultsHint') : t('admin.postsEmptyHint'),
        q || status ? raw('') : html`<a class="btn btn-primary" href="${buildPath('/admin/posts/new')}">${t('admin.newPost')}</a>`,
      );

  const body = html`
    <div class="list-toolbar">
      ${statusTabs('/admin/posts', status, q, t)}
      <form class="list-search" data-list-search role="search">
        <input type="search" name="q" value="${q}" placeholder="${t('admin.searchPostsPlaceholder')}" aria-label="${t('admin.search')}">
      </form>
    </div>
    <section class="card">
      ${table}
      ${paginationHtml(page, totalPages, (p) => buildPath('/admin/posts', { status, q, page: p > 1 ? p : undefined }), t, lang)}
    </section>`;

  setHtml(
    root,
    adminLayout(ctx, 'posts', t('admin.posts'), body, html`<a class="btn btn-primary" href="${buildPath('/admin/posts/new')}">${t('admin.newPost')}</a>`),
  );
  bindAdminChrome(root, ctx);
  bindListControls(root, ctx, {
    basePath: '/admin/posts',
    status,
    q,
    onDelete: async (id) => {
      await ctx.cms.deletePost(id);
      toast(t('admin.postDeleted'));
      ctx.rerender();
    },
  });
}

export async function renderPostEditor(root: HTMLElement, ctx: AppContext, id?: string): Promise<void> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const [post, categories] = await Promise.all([
    id ? ctx.cms.getPost(id) : Promise.resolve<Post | null>(null),
    ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' }),
  ]);

  const body = html`
    <form id="post-form" class="editor" novalidate>
      <p class="form-error" role="alert"></p>
      <div class="editor-grid">
        <div class="editor-main">
          <div class="card">
            <div class="field" data-field="title">
              <label for="title">${t('admin.title')}</label>
              <input id="title" name="title" class="input-lg" value="${post?.title ?? ''}" maxlength="200" required placeholder="${t('admin.postTitlePlaceholder')}">
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="slug">
              <label for="slug">${t('admin.slug')}</label>
              <input id="slug" name="slug" dir="ltr" value="${post?.slug ?? ''}" maxlength="200" placeholder="my-post-slug">
              <span class="field-hint">${t('admin.slugHintPost')}</span>
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="excerpt">
              <label for="excerpt">${t('admin.excerpt')}</label>
              <textarea id="excerpt" name="excerpt" rows="2" maxlength="500" placeholder="${t('admin.excerptPlaceholder')}">${post?.excerpt ?? ''}</textarea>
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="content">
              <div class="field-label-row">
                <label for="content">${t('admin.postContent')}</label>
                <button class="btn btn-sm btn-ghost" type="button" id="toggle-preview">${t('admin.preview')}</button>
              </div>
              <textarea id="content" name="content" rows="18" class="code-area" placeholder="${t('admin.postContentPlaceholder')}">${post?.content ?? ''}</textarea>
              <div id="content-preview" class="preview prose" hidden></div>
              <span class="field-error"></span>
            </div>
          </div>
        </div>
        <aside class="editor-side">
          <div class="card">
            <h3>${t('admin.publishing')}</h3>
            <div class="field" data-field="status">
              <label for="status">${t('admin.status')}</label>
              <select id="status" name="status">
                <option value="draft"${post?.status !== 'published' ? raw(' selected') : ''}>${t('admin.draft')}</option>
                <option value="published"${post?.status === 'published' ? raw(' selected') : ''}>${t('admin.published')}</option>
              </select>
              <span class="field-error"></span>
            </div>
            <div class="editor-actions">
              <button class="btn btn-primary btn-block" type="submit">${id ? t('admin.save') : t('admin.createPost')}</button>
              ${post?.status === 'published'
                ? html`<a class="btn btn-outline btn-block" href="${buildPath(`/post/${encodeURIComponent(post.slug)}`)}" target="_blank" rel="noopener">${t('admin.viewOnSite')}</a>`
                : ''}
            </div>
            ${post ? html`<p class="muted editor-meta">${t('admin.postUpdatedAt', { date: formatDate(post.updated_at, true, lang) })}</p>` : ''}
          </div>
          <div class="card">
            <h3>${t('admin.taxonomy')}</h3>
            <div class="field" data-field="category_id">
              <label for="category_id">${t('admin.category')}</label>
              <select id="category_id" name="category_id">
                <option value="">${t('admin.noCategory')}</option>
                ${categories.items.map(
                  (c) => html`<option value="${c.id}"${post?.category_id === c.id ? raw(' selected') : ''}>${c.name}</option>`,
                )}
              </select>
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="tags">
              <label for="tags">${t('admin.tags')}</label>
              <input id="tags" name="tags" value="${(post?.tags ?? []).join(', ')}" placeholder="${t('admin.tagsPlaceholder')}">
              <span class="field-hint">${t('admin.tagsHint')}</span>
              <span class="field-error"></span>
            </div>
          </div>
          <div class="card">
            <h3>${t('admin.featuredImage')}</h3>
            <div class="field" data-field="featured_image">
              <label for="featured_image">${t('admin.imageUrl')}</label>
              <input id="featured_image" name="featured_image" dir="ltr" value="${post?.featured_image ?? ''}" maxlength="2000" placeholder="https://example.com/image.jpg">
              <span class="field-hint">${t('admin.imageUrlHint')}</span>
              <span class="field-error"></span>
            </div>
            <div class="media-upload">
              <input id="featured_image_file" class="sr-only" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif">
              <label for="featured_image_file" class="btn btn-sm btn-outline">${t('admin.uploadImage')}</label>
              <span class="field-hint" id="upload-status" role="status">${t('admin.uploadHint')}</span>
            </div>
            <img id="featured_preview" class="media-preview" alt="${t('admin.featuredPreviewAlt')}"${post?.featured_image ? '' : raw(' hidden')}>
          </div>
          ${post
            ? html`<button class="btn btn-danger-ghost btn-block" type="button" data-delete="${post.id}" data-title="${post.title}">${t('admin.deletePost')}</button>`
            : ''}
        </aside>
      </div>
    </form>`;

  setHtml(
    root,
    adminLayout(
      ctx,
      'posts',
      id ? t('admin.editPost') : t('admin.newPost'),
      body,
      html`<a class="btn btn-sm btn-ghost" href="${buildPath('/admin/posts')}">${t('admin.backToList')}</a>`,
    ),
  );
  bindAdminChrome(root, ctx);

  const form = root.querySelector<HTMLFormElement>('#post-form');
  if (!form) return;

  // Auto-slug: only while creating, and only until the user edits the slug manually.
  const titleInput = form.querySelector<HTMLInputElement>('#title');
  const slugInput = form.querySelector<HTMLInputElement>('#slug');
  let slugTouched = Boolean(post);
  slugInput?.addEventListener('input', () => {
    slugTouched = true;
  });
  titleInput?.addEventListener('input', () => {
    if (!slugTouched && slugInput) slugInput.value = slugify(titleInput.value);
  });

  // Featured image upload: POST /media → storage trigger → `media` function optimizes to WebP.
  const imageInput = form.querySelector<HTMLInputElement>('#featured_image');
  const fileInput = form.querySelector<HTMLInputElement>('#featured_image_file');
  const uploadStatus = form.querySelector<HTMLElement>('#upload-status');
  const imagePreview = form.querySelector<HTMLImageElement>('#featured_preview');
  const showPreview = (url: string): void => {
    if (!imagePreview) return;
    const value = url.trim();
    imagePreview.hidden = !value;
    if (value) imagePreview.src = value;
    else imagePreview.removeAttribute('src');
  };
  showPreview(post?.featured_image ?? '');
  imageInput?.addEventListener('change', () => showPreview(imageInput.value));
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file || !imageInput) return;
    if (file.size > 5 * 1024 * 1024) {
      toast(t('admin.imageTooLarge'), 'error');
      fileInput.value = '';
      return;
    }
    fileInput.disabled = true;
    if (uploadStatus) uploadStatus.textContent = t('admin.uploading');
    try {
      const item = await ctx.cms.uploadMedia(file);
      imageInput.value = item.url;
      showPreview(item.url);
      if (uploadStatus) {
        uploadStatus.textContent = t('admin.imageOptimized', {
          w: formatNumber(item.width ?? 0, lang),
          h: formatNumber(item.height ?? 0, lang),
          kb: formatNumber(Math.max(1, Math.round(item.size_bytes / 1024)), lang),
        });
      }
      toast(t('admin.imageUploaded'));
    } catch (err) {
      const message = err instanceof Error ? err.message : t('admin.imageUploadFailed');
      if (uploadStatus) uploadStatus.textContent = message;
      toast(message, 'error');
    } finally {
      fileInput.disabled = false;
      fileInput.value = '';
    }
  });

  // Markdown preview toggle
  const preview = form.querySelector<HTMLElement>('#content-preview');
  const contentArea = form.querySelector<HTMLTextAreaElement>('#content');
  const toggle = form.querySelector<HTMLButtonElement>('#toggle-preview');
  toggle?.addEventListener('click', () => {
    if (!preview || !contentArea) return;
    const show = preview.hidden !== false;
    if (show) preview.innerHTML = renderMarkdown(contentArea.value);
    preview.hidden = !show;
    toggle.textContent = show ? t('admin.closePreview') : t('admin.preview');
    preview.classList.toggle('is-open', show);
  });

  form.querySelector<HTMLButtonElement>('[data-delete]')?.addEventListener('click', async (event) => {
    if (!post) return;
    if (!window.confirm(t('admin.confirmDelete', { title: post.title }))) return;
    const btn = event.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    try {
      await ctx.cms.deletePost(post.id);
      toast(t('admin.postDeleted'));
      ctx.navigate('/admin/posts');
    } catch (err) {
      btn.disabled = false;
      toast(err instanceof Error ? err.message : t('admin.deleteFailed'), 'error');
    }
  });

  bindSubmit(form, async () => {
    const title = fieldValue(form, 'title').trim();
    if (!title) {
      toast(t('admin.titleRequired'), 'error');
      titleInput?.focus();
      return;
    }
    const slug = await ctx.cms.uniqueSlug('posts', fieldValue(form, 'slug').trim() || title, post?.id);
    const input: PostInput = {
      title,
      slug,
      excerpt: fieldValue(form, 'excerpt').trim(),
      content: fieldValue(form, 'content'),
      category_id: fieldValue(form, 'category_id') || null,
      tags: parseTags(fieldValue(form, 'tags')),
      status: fieldValue(form, 'status') === 'published' ? 'published' : 'draft',
      featured_image: fieldValue(form, 'featured_image').trim(),
    };
    if (post) {
      await ctx.cms.updatePost(post.id, input);
      toast(t('admin.saved'));
      ctx.rerender();
    } else {
      const created = await ctx.cms.createPost(input);
      toast(t('admin.postCreated'));
      ctx.navigate(`/admin/posts/${created.id}`);
    }
  });
}

// ── Pages ───────────────────────────────────────────────────────────────────

export async function renderPageList(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const status = parseStatus(route.query.get('status'));
  const q = route.query.get('q')?.trim() ?? '';
  const page = parsePage(route.query.get('page'));
  const pages = await ctx.cms.listPages({ status, q, limit: PER_PAGE, offset: (page - 1) * PER_PAGE });
  const totalPages = Math.max(1, Math.ceil(pages.total / PER_PAGE));

  const table = pages.items.length
    ? html`<div class="table-wrap">
        <table class="table">
          <thead><tr><th>${t('admin.title')}</th><th>${t('admin.status')}</th><th>${t('admin.updated')}</th><th><span class="sr-only">${t('admin.actions')}</span></th></tr></thead>
          <tbody>
            ${pages.items.map(
              (p) =>
                html`<tr>
                  <td>
                    <a class="table-title" href="${buildPath(`/admin/pages/${p.id}`)}">${p.title}</a>
                    <div class="table-sub muted" dir="ltr">/${p.slug}</div>
                  </td>
                  <td>${statusBadge(p.status, t)}</td>
                  <td class="muted nowrap">${formatDate(p.updated_at, false, lang)}</td>
                  <td class="cell-actions">
                    <a class="btn btn-sm btn-outline" href="${buildPath(`/admin/pages/${p.id}`)}">${t('admin.edit')}</a>
                    ${p.status === 'published'
                      ? html`<a class="btn btn-sm btn-ghost" href="${buildPath(`/page/${encodeURIComponent(p.slug)}`)}" target="_blank" rel="noopener">${t('admin.view')}</a>`
                      : ''}
                    <button class="btn btn-sm btn-danger-ghost" type="button" data-delete="${p.id}" data-title="${p.title}">${t('admin.delete')}</button>
                  </td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`
    : emptyState(
        q || status ? t('admin.noResultsTitle') : t('admin.pagesEmptyTitle'),
        q || status ? t('admin.noResultsHint') : t('admin.pagesEmptyHint'),
        q || status ? raw('') : html`<a class="btn btn-primary" href="${buildPath('/admin/pages/new')}">${t('admin.newPage')}</a>`,
      );

  const body = html`
    <div class="list-toolbar">
      ${statusTabs('/admin/pages', status, q, t)}
      <form class="list-search" data-list-search role="search">
        <input type="search" name="q" value="${q}" placeholder="${t('admin.searchPagesPlaceholder')}" aria-label="${t('admin.search')}">
      </form>
    </div>
    <section class="card">
      ${table}
      ${paginationHtml(page, totalPages, (p) => buildPath('/admin/pages', { status, q, page: p > 1 ? p : undefined }), t, lang)}
    </section>`;

  setHtml(
    root,
    adminLayout(ctx, 'pages', t('admin.pages'), body, html`<a class="btn btn-primary" href="${buildPath('/admin/pages/new')}">${t('admin.newPage')}</a>`),
  );
  bindAdminChrome(root, ctx);
  bindListControls(root, ctx, {
    basePath: '/admin/pages',
    status,
    q,
    onDelete: async (id) => {
      await ctx.cms.deletePage(id);
      toast(t('admin.pageDeleted'));
      ctx.rerender();
    },
  });
}

export async function renderPageEditor(root: HTMLElement, ctx: AppContext, id?: string): Promise<void> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const page: Page | null = id ? await ctx.cms.getPage(id) : null;

  const body = html`
    <form id="page-form" class="editor" novalidate>
      <p class="form-error" role="alert"></p>
      <div class="editor-grid">
        <div class="editor-main">
          <div class="card">
            <div class="field" data-field="title">
              <label for="title">${t('admin.title')}</label>
              <input id="title" name="title" class="input-lg" value="${page?.title ?? ''}" maxlength="200" required placeholder="${t('admin.pageTitlePlaceholder')}">
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="slug">
              <label for="slug">${t('admin.slug')}</label>
              <input id="slug" name="slug" dir="ltr" value="${page?.slug ?? ''}" maxlength="200" placeholder="about-us">
              <span class="field-hint">${t('admin.slugHintShort')}</span>
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="content">
              <div class="field-label-row">
                <label for="content">${t('admin.pageContent')}</label>
                <button class="btn btn-sm btn-ghost" type="button" id="toggle-preview">${t('admin.preview')}</button>
              </div>
              <textarea id="content" name="content" rows="18" class="code-area" placeholder="${t('admin.pageContentPlaceholder')}">${page?.content ?? ''}</textarea>
              <div id="content-preview" class="preview prose" hidden></div>
              <span class="field-error"></span>
            </div>
          </div>
        </div>
        <aside class="editor-side">
          <div class="card">
            <h3>${t('admin.publishing')}</h3>
            <div class="field" data-field="status">
              <label for="status">${t('admin.status')}</label>
              <select id="status" name="status">
                <option value="draft"${page?.status !== 'published' ? raw(' selected') : ''}>${t('admin.draft')}</option>
                <option value="published"${page?.status === 'published' ? raw(' selected') : ''}>${t('admin.published')}</option>
              </select>
              <span class="field-error"></span>
            </div>
            <div class="editor-actions">
              <button class="btn btn-primary btn-block" type="submit">${id ? t('admin.save') : t('admin.createPage')}</button>
              ${page?.status === 'published'
                ? html`<a class="btn btn-outline btn-block" href="${buildPath(`/page/${encodeURIComponent(page.slug)}`)}" target="_blank" rel="noopener">${t('admin.viewOnSite')}</a>`
                : ''}
            </div>
            ${page ? html`<p class="muted editor-meta">${t('admin.postUpdatedAt', { date: formatDate(page.updated_at, true, lang) })}</p>` : ''}
          </div>
          ${page
            ? html`<button class="btn btn-danger-ghost btn-block" type="button" data-delete="${page.id}" data-title="${page.title}">${t('admin.deletePage')}</button>`
            : ''}
        </aside>
      </div>
    </form>`;

  setHtml(
    root,
    adminLayout(
      ctx,
      'pages',
      id ? t('admin.editPage') : t('admin.newPage'),
      body,
      html`<a class="btn btn-sm btn-ghost" href="${buildPath('/admin/pages')}">${t('admin.backToList')}</a>`,
    ),
  );
  bindAdminChrome(root, ctx);

  const form = root.querySelector<HTMLFormElement>('#page-form');
  if (!form) return;

  const titleInput = form.querySelector<HTMLInputElement>('#title');
  const slugInput = form.querySelector<HTMLInputElement>('#slug');
  let slugTouched = Boolean(page);
  slugInput?.addEventListener('input', () => {
    slugTouched = true;
  });
  titleInput?.addEventListener('input', () => {
    if (!slugTouched && slugInput) slugInput.value = slugify(titleInput.value);
  });

  const preview = form.querySelector<HTMLElement>('#content-preview');
  const contentArea = form.querySelector<HTMLTextAreaElement>('#content');
  const toggle = form.querySelector<HTMLButtonElement>('#toggle-preview');
  toggle?.addEventListener('click', () => {
    if (!preview || !contentArea) return;
    const show = preview.hidden !== false;
    if (show) preview.innerHTML = renderMarkdown(contentArea.value);
    preview.hidden = !show;
    toggle.textContent = show ? t('admin.closePreview') : t('admin.preview');
    preview.classList.toggle('is-open', show);
  });

  form.querySelector<HTMLButtonElement>('[data-delete]')?.addEventListener('click', async (event) => {
    if (!page) return;
    if (!window.confirm(t('admin.confirmDelete', { title: page.title }))) return;
    const btn = event.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    try {
      await ctx.cms.deletePage(page.id);
      toast(t('admin.pageDeleted'));
      ctx.navigate('/admin/pages');
    } catch (err) {
      btn.disabled = false;
      toast(err instanceof Error ? err.message : t('admin.deleteFailed'), 'error');
    }
  });

  bindSubmit(form, async () => {
    const title = fieldValue(form, 'title').trim();
    if (!title) {
      toast(t('admin.pageTitleRequired'), 'error');
      titleInput?.focus();
      return;
    }
    const slug = await ctx.cms.uniqueSlug('pages', fieldValue(form, 'slug').trim() || title, page?.id);
    const input: PageInput = {
      title,
      slug,
      content: fieldValue(form, 'content'),
      status: fieldValue(form, 'status') === 'published' ? 'published' : 'draft',
    };
    if (page) {
      await ctx.cms.updatePage(page.id, input);
      toast(t('admin.saved'));
      ctx.rerender();
    } else {
      const created = await ctx.cms.createPage(input);
      toast(t('admin.pageCreated'));
      ctx.navigate(`/admin/pages/${created.id}`);
    }
  });
}
