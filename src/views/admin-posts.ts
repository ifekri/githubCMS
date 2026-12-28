import type { AppContext } from '../context.ts';
import { formatDate, parseTags } from '../lib/format.ts';
import { bindSubmit, fieldValue } from '../lib/forms.ts';
import { html, raw, setHtml, type SafeHtml } from '../lib/html.ts';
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

function statusTabs(basePath: string, current: Status | undefined, q: string): SafeHtml {
  const tabs: Array<{ value: Status | undefined; label: string }> = [
    { value: undefined, label: 'همه' },
    { value: 'published', label: 'منتشرشده' },
    { value: 'draft', label: 'پیش‌نویس' },
  ];
  return html`<nav class="tabs" aria-label="فیلتر وضعیت">
    ${tabs.map(
      (t) =>
        html`<a class="tab ${t.value === current ? 'active' : ''}" href="${buildPath(basePath, { status: t.value, q })}">${t.label}</a>`,
    )}
  </nav>`;
}

function bindListControls(
  root: HTMLElement,
  ctx: AppContext,
  opts: { basePath: string; status?: Status; q: string; onDelete: (id: string, title: string, button: HTMLButtonElement) => Promise<void> },
): void {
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
      if (!window.confirm(`«${title}» حذف شود؟ این عملیات قابل بازگشت نیست.`)) return;
      btn.disabled = true;
      try {
        await opts.onDelete(id, title, btn);
      } catch (err) {
        btn.disabled = false;
        toast(err instanceof Error ? err.message : 'خطا در حذف', 'error');
      }
    });
  });
}

// ── Posts ───────────────────────────────────────────────────────────────────

export async function renderPostList(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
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
          <thead><tr><th>عنوان</th><th>دسته‌بندی</th><th>وضعیت</th><th>آخرین ویرایش</th><th><span class="sr-only">عملیات</span></th></tr></thead>
          <tbody>
            ${posts.items.map((p) => {
              const cat = p.category_id ? cats.get(p.category_id) : undefined;
              return html`<tr>
                <td>
                  <a class="table-title" href="${buildPath(`/admin/posts/${p.id}`)}">${p.title}</a>
                  <div class="table-sub muted" dir="ltr">/${p.slug}</div>
                </td>
                <td>${cat ? cat.name : html`<span class="muted">—</span>`}</td>
                <td>${statusBadge(p.status)}</td>
                <td class="muted nowrap">${formatDate(p.updated_at)}</td>
                <td class="cell-actions">
                  <a class="btn btn-sm btn-outline" href="${buildPath(`/admin/posts/${p.id}`)}">ویرایش</a>
                  ${p.status === 'published'
                    ? html`<a class="btn btn-sm btn-ghost" href="${buildPath(`/post/${encodeURIComponent(p.slug)}`)}" target="_blank" rel="noopener">مشاهده</a>`
                    : ''}
                  <button class="btn btn-sm btn-danger-ghost" type="button" data-delete="${p.id}" data-title="${p.title}">حذف</button>
                </td>
              </tr>`;
            })}
          </tbody>
        </table>
      </div>`
    : emptyState(
        q || status ? 'نتیجه‌ای یافت نشد' : 'هنوز نوشته‌ای ندارید',
        q || status ? 'فیلترها یا عبارت جستجو را تغییر دهید.' : 'اولین نوشته خود را بنویسید و منتشر کنید.',
        q || status ? raw('') : html`<a class="btn btn-primary" href="${buildPath('/admin/posts/new')}">نوشته جدید</a>`,
      );

  const body = html`
    <div class="list-toolbar">
      ${statusTabs('/admin/posts', status, q)}
      <form class="list-search" data-list-search role="search">
        <input type="search" name="q" value="${q}" placeholder="جستجو در عنوان و متن…" aria-label="جستجو">
      </form>
    </div>
    <section class="card">
      ${table}
      ${paginationHtml(page, totalPages, (p) => buildPath('/admin/posts', { status, q, page: p > 1 ? p : undefined }))}
    </section>`;

  setHtml(
    root,
    adminLayout(ctx, 'posts', 'نوشته‌ها', body, html`<a class="btn btn-primary" href="${buildPath('/admin/posts/new')}">نوشته جدید</a>`),
  );
  bindAdminChrome(root, ctx);
  bindListControls(root, ctx, {
    basePath: '/admin/posts',
    status,
    q,
    onDelete: async (id) => {
      await ctx.cms.deletePost(id);
      toast('نوشته حذف شد');
      ctx.rerender();
    },
  });
}

export async function renderPostEditor(root: HTMLElement, ctx: AppContext, id?: string): Promise<void> {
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
              <label for="title">عنوان</label>
              <input id="title" name="title" class="input-lg" value="${post?.title ?? ''}" maxlength="200" required placeholder="عنوان نوشته">
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="slug">
              <label for="slug">نامک (Slug)</label>
              <input id="slug" name="slug" dir="ltr" value="${post?.slug ?? ''}" maxlength="200" placeholder="my-post-slug">
              <span class="field-hint">در آدرس نوشته استفاده می‌شود؛ فقط حروف، اعداد و خط تیره. اگر خالی بماند از عنوان ساخته می‌شود.</span>
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="excerpt">
              <label for="excerpt">خلاصه</label>
              <textarea id="excerpt" name="excerpt" rows="2" maxlength="500" placeholder="خلاصه کوتاه نوشته (اختیاری)">${post?.excerpt ?? ''}</textarea>
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="content">
              <div class="field-label-row">
                <label for="content">متن نوشته (Markdown)</label>
                <button class="btn btn-sm btn-ghost" type="button" id="toggle-preview">پیش‌نمایش</button>
              </div>
              <textarea id="content" name="content" rows="18" class="code-area" placeholder="متن نوشته را با Markdown بنویسید…">${post?.content ?? ''}</textarea>
              <div id="content-preview" class="preview prose" hidden></div>
              <span class="field-error"></span>
            </div>
          </div>
        </div>
        <aside class="editor-side">
          <div class="card">
            <h3>انتشار</h3>
            <div class="field" data-field="status">
              <label for="status">وضعیت</label>
              <select id="status" name="status">
                <option value="draft"${post?.status !== 'published' ? raw(' selected') : ''}>پیش‌نویس</option>
                <option value="published"${post?.status === 'published' ? raw(' selected') : ''}>منتشرشده</option>
              </select>
              <span class="field-error"></span>
            </div>
            <div class="editor-actions">
              <button class="btn btn-primary btn-block" type="submit">${id ? 'ذخیره تغییرات' : 'ایجاد نوشته'}</button>
              ${post?.status === 'published'
                ? html`<a class="btn btn-outline btn-block" href="${buildPath(`/post/${encodeURIComponent(post.slug)}`)}" target="_blank" rel="noopener">مشاهده در سایت</a>`
                : ''}
            </div>
            ${post ? html`<p class="muted editor-meta">آخرین ویرایش: ${formatDate(post.updated_at, true)}</p>` : ''}
          </div>
          <div class="card">
            <h3>دسته‌بندی و برچسب‌ها</h3>
            <div class="field" data-field="category_id">
              <label for="category_id">دسته‌بندی</label>
              <select id="category_id" name="category_id">
                <option value="">بدون دسته‌بندی</option>
                ${categories.items.map(
                  (c) => html`<option value="${c.id}"${post?.category_id === c.id ? raw(' selected') : ''}>${c.name}</option>`,
                )}
              </select>
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="tags">
              <label for="tags">برچسب‌ها</label>
              <input id="tags" name="tags" value="${(post?.tags ?? []).join('، ')}" placeholder="مثلاً: طراحی، وب">
              <span class="field-hint">با ویرگول جدا کنید.</span>
              <span class="field-error"></span>
            </div>
          </div>
          <div class="card">
            <h3>تصویر شاخص</h3>
            <div class="field" data-field="featured_image">
              <label for="featured_image">آدرس تصویر</label>
              <input id="featured_image" name="featured_image" dir="ltr" value="${post?.featured_image ?? ''}" maxlength="2000" placeholder="https://example.com/image.jpg">
              <span class="field-hint">آدرس کامل با http(s):// یا مسیر نسبی با / — یا تصویر را بارگذاری کنید.</span>
              <span class="field-error"></span>
            </div>
            <div class="media-upload">
              <input id="featured_image_file" class="sr-only" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif">
              <label for="featured_image_file" class="btn btn-sm btn-outline">بارگذاری تصویر</label>
              <span class="field-hint" id="upload-status" role="status">حداکثر ۵ مگابایت؛ خروجی به WebP بهینه تبدیل می‌شود.</span>
            </div>
            <img id="featured_preview" class="media-preview" alt="پیش‌نمایش تصویر شاخص"${post?.featured_image ? '' : raw(' hidden')}>
          </div>
          ${post
            ? html`<button class="btn btn-danger-ghost btn-block" type="button" data-delete="${post.id}" data-title="${post.title}">حذف نوشته</button>`
            : ''}
        </aside>
      </div>
    </form>`;

  setHtml(
    root,
    adminLayout(ctx, 'posts', id ? 'ویرایش نوشته' : 'نوشته جدید', body, html`<a class="btn btn-sm btn-ghost" href="${buildPath('/admin/posts')}">بازگشت به لیست</a>`),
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
      toast('حجم تصویر نباید بیشتر از ۵ مگابایت باشد', 'error');
      fileInput.value = '';
      return;
    }
    fileInput.disabled = true;
    if (uploadStatus) uploadStatus.textContent = 'در حال بارگذاری و بهینه‌سازی تصویر…';
    try {
      const item = await ctx.cms.uploadMedia(file);
      imageInput.value = item.url;
      showPreview(item.url);
      if (uploadStatus) {
        uploadStatus.textContent = `تصویر بهینه شد (${item.width ?? '?'}×${item.height ?? '?'}، ${Math.max(1, Math.round(item.size_bytes / 1024))} کیلوبایت).`;
      }
      toast('تصویر بارگذاری شد');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'بارگذاری تصویر ناموفق بود';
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
    toggle.textContent = show ? 'بستن پیش‌نمایش' : 'پیش‌نمایش';
    preview.classList.toggle('is-open', show);
  });

  form.querySelector<HTMLButtonElement>('[data-delete]')?.addEventListener('click', async (event) => {
    if (!post) return;
    if (!window.confirm(`نوشته «${post.title}» حذف شود؟ این عملیات قابل بازگشت نیست.`)) return;
    const btn = event.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    try {
      await ctx.cms.deletePost(post.id);
      toast('نوشته حذف شد');
      ctx.navigate('/admin/posts');
    } catch (err) {
      btn.disabled = false;
      toast(err instanceof Error ? err.message : 'خطا در حذف', 'error');
    }
  });

  bindSubmit(form, async () => {
    const title = fieldValue(form, 'title').trim();
    if (!title) {
      toast('عنوان نوشته را وارد کنید', 'error');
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
      toast('تغییرات ذخیره شد');
      ctx.rerender();
    } else {
      const created = await ctx.cms.createPost(input);
      toast('نوشته ایجاد شد');
      ctx.navigate(`/admin/posts/${created.id}`);
    }
  });
}

// ── Pages ───────────────────────────────────────────────────────────────────

export async function renderPageList(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  const status = parseStatus(route.query.get('status'));
  const q = route.query.get('q')?.trim() ?? '';
  const page = parsePage(route.query.get('page'));
  const pages = await ctx.cms.listPages({ status, q, limit: PER_PAGE, offset: (page - 1) * PER_PAGE });
  const totalPages = Math.max(1, Math.ceil(pages.total / PER_PAGE));

  const table = pages.items.length
    ? html`<div class="table-wrap">
        <table class="table">
          <thead><tr><th>عنوان</th><th>وضعیت</th><th>آخرین ویرایش</th><th><span class="sr-only">عملیات</span></th></tr></thead>
          <tbody>
            ${pages.items.map(
              (p) =>
                html`<tr>
                  <td>
                    <a class="table-title" href="${buildPath(`/admin/pages/${p.id}`)}">${p.title}</a>
                    <div class="table-sub muted" dir="ltr">/${p.slug}</div>
                  </td>
                  <td>${statusBadge(p.status)}</td>
                  <td class="muted nowrap">${formatDate(p.updated_at)}</td>
                  <td class="cell-actions">
                    <a class="btn btn-sm btn-outline" href="${buildPath(`/admin/pages/${p.id}`)}">ویرایش</a>
                    ${p.status === 'published'
                      ? html`<a class="btn btn-sm btn-ghost" href="${buildPath(`/page/${encodeURIComponent(p.slug)}`)}" target="_blank" rel="noopener">مشاهده</a>`
                      : ''}
                    <button class="btn btn-sm btn-danger-ghost" type="button" data-delete="${p.id}" data-title="${p.title}">حذف</button>
                  </td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`
    : emptyState(
        q || status ? 'نتیجه‌ای یافت نشد' : 'هنوز برگه‌ای ندارید',
        q || status ? 'فیلترها یا عبارت جستجو را تغییر دهید.' : 'برگه‌هایی مثل «درباره ما» و «تماس با ما» را اینجا بسازید.',
        q || status ? raw('') : html`<a class="btn btn-primary" href="${buildPath('/admin/pages/new')}">برگه جدید</a>`,
      );

  const body = html`
    <div class="list-toolbar">
      ${statusTabs('/admin/pages', status, q)}
      <form class="list-search" data-list-search role="search">
        <input type="search" name="q" value="${q}" placeholder="جستجو در برگه‌ها…" aria-label="جستجو">
      </form>
    </div>
    <section class="card">
      ${table}
      ${paginationHtml(page, totalPages, (p) => buildPath('/admin/pages', { status, q, page: p > 1 ? p : undefined }))}
    </section>`;

  setHtml(
    root,
    adminLayout(ctx, 'pages', 'برگه‌ها', body, html`<a class="btn btn-primary" href="${buildPath('/admin/pages/new')}">برگه جدید</a>`),
  );
  bindAdminChrome(root, ctx);
  bindListControls(root, ctx, {
    basePath: '/admin/pages',
    status,
    q,
    onDelete: async (id) => {
      await ctx.cms.deletePage(id);
      toast('برگه حذف شد');
      ctx.rerender();
    },
  });
}

export async function renderPageEditor(root: HTMLElement, ctx: AppContext, id?: string): Promise<void> {
  const page: Page | null = id ? await ctx.cms.getPage(id) : null;

  const body = html`
    <form id="page-form" class="editor" novalidate>
      <p class="form-error" role="alert"></p>
      <div class="editor-grid">
        <div class="editor-main">
          <div class="card">
            <div class="field" data-field="title">
              <label for="title">عنوان</label>
              <input id="title" name="title" class="input-lg" value="${page?.title ?? ''}" maxlength="200" required placeholder="مثلاً: درباره ما">
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="slug">
              <label for="slug">نامک (Slug)</label>
              <input id="slug" name="slug" dir="ltr" value="${page?.slug ?? ''}" maxlength="200" placeholder="about-us">
              <span class="field-hint">اگر خالی بماند از عنوان ساخته می‌شود.</span>
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="content">
              <div class="field-label-row">
                <label for="content">متن برگه (Markdown)</label>
                <button class="btn btn-sm btn-ghost" type="button" id="toggle-preview">پیش‌نمایش</button>
              </div>
              <textarea id="content" name="content" rows="18" class="code-area" placeholder="متن برگه را با Markdown بنویسید…">${page?.content ?? ''}</textarea>
              <div id="content-preview" class="preview prose" hidden></div>
              <span class="field-error"></span>
            </div>
          </div>
        </div>
        <aside class="editor-side">
          <div class="card">
            <h3>انتشار</h3>
            <div class="field" data-field="status">
              <label for="status">وضعیت</label>
              <select id="status" name="status">
                <option value="draft"${page?.status !== 'published' ? raw(' selected') : ''}>پیش‌نویس</option>
                <option value="published"${page?.status === 'published' ? raw(' selected') : ''}>منتشرشده</option>
              </select>
              <span class="field-error"></span>
            </div>
            <div class="editor-actions">
              <button class="btn btn-primary btn-block" type="submit">${id ? 'ذخیره تغییرات' : 'ایجاد برگه'}</button>
              ${page?.status === 'published'
                ? html`<a class="btn btn-outline btn-block" href="${buildPath(`/page/${encodeURIComponent(page.slug)}`)}" target="_blank" rel="noopener">مشاهده در سایت</a>`
                : ''}
            </div>
            ${page ? html`<p class="muted editor-meta">آخرین ویرایش: ${formatDate(page.updated_at, true)}</p>` : ''}
          </div>
          ${page
            ? html`<button class="btn btn-danger-ghost btn-block" type="button" data-delete="${page.id}" data-title="${page.title}">حذف برگه</button>`
            : ''}
        </aside>
      </div>
    </form>`;

  setHtml(
    root,
    adminLayout(ctx, 'pages', id ? 'ویرایش برگه' : 'برگه جدید', body, html`<a class="btn btn-sm btn-ghost" href="${buildPath('/admin/pages')}">بازگشت به لیست</a>`),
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
    toggle.textContent = show ? 'بستن پیش‌نمایش' : 'پیش‌نمایش';
    preview.classList.toggle('is-open', show);
  });

  form.querySelector<HTMLButtonElement>('[data-delete]')?.addEventListener('click', async (event) => {
    if (!page) return;
    if (!window.confirm(`برگه «${page.title}» حذف شود؟ این عملیات قابل بازگشت نیست.`)) return;
    const btn = event.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    try {
      await ctx.cms.deletePage(page.id);
      toast('برگه حذف شد');
      ctx.navigate('/admin/pages');
    } catch (err) {
      btn.disabled = false;
      toast(err instanceof Error ? err.message : 'خطا در حذف', 'error');
    }
  });

  bindSubmit(form, async () => {
    const title = fieldValue(form, 'title').trim();
    if (!title) {
      toast('عنوان برگه را وارد کنید', 'error');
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
      toast('تغییرات ذخیره شد');
      ctx.rerender();
    } else {
      const created = await ctx.cms.createPage(input);
      toast('برگه ایجاد شد');
      ctx.navigate(`/admin/pages/${created.id}`);
    }
  });
}
