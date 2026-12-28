import type { AppContext } from '../context.ts';
import { copyText } from '../lib/clipboard.ts';
import { formatDate, truncate } from '../lib/format.ts';
import { bindSubmit, fieldValue } from '../lib/forms.ts';
import { html, raw, setHtml, type SafeHtml } from '../lib/html.ts';
import { buildPath, type ParsedRoute } from '../lib/router.ts';
import { slugify } from '../lib/slug.ts';
import { toast } from '../lib/toast.ts';
import type { Category, CategoryInput } from '../types.ts';
import { adminLayout, bindAdminChrome } from './admin.ts';
import { emptyState } from './components.ts';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '۰ کیلوبایت';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('fa-IR')} کیلوبایت`;
  return `${(bytes / (1024 * 1024)).toLocaleString('fa-IR', { maximumFractionDigits: 1 })} مگابایت`;
}

// ── Categories ──────────────────────────────────────────────────────────────

export async function renderCategoryList(root: HTMLElement, ctx: AppContext, _route: ParsedRoute): Promise<void> {
  const categories = await ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' });

  const table = categories.items.length
    ? html`<div class="table-wrap">
        <table class="table">
          <thead><tr><th>نام</th><th>توضیحات</th><th><span class="sr-only">عملیات</span></th></tr></thead>
          <tbody>
            ${categories.items.map(
              (c) =>
                html`<tr>
                  <td>
                    <a class="table-title" href="${buildPath(`/admin/categories/${c.id}`)}">${c.name}</a>
                    <div class="table-sub muted" dir="ltr">/${c.slug}</div>
                  </td>
                  <td class="muted">${c.description ? truncate(c.description, 70) : '—'}</td>
                  <td class="cell-actions">
                    <a class="btn btn-sm btn-outline" href="${buildPath(`/admin/categories/${c.id}`)}">ویرایش</a>
                    <a class="btn btn-sm btn-ghost" href="${buildPath(`/category/${encodeURIComponent(c.slug)}`)}" target="_blank" rel="noopener">مشاهده</a>
                    <button class="btn btn-sm btn-danger-ghost" type="button" data-delete="${c.id}" data-title="${c.name}">حذف</button>
                  </td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`
    : emptyState(
        'هنوز دسته‌بندی ندارید',
        'برای مرتب‌سازی نوشته‌ها چند دسته‌بندی بسازید.',
        html`<a class="btn btn-primary" href="${buildPath('/admin/categories/new')}">دسته‌بندی جدید</a>`,
      );

  setHtml(
    root,
    adminLayout(
      ctx,
      'categories',
      'دسته‌بندی‌ها',
      html`<section class="card">${table}</section>`,
      html`<a class="btn btn-primary" href="${buildPath('/admin/categories/new')}">دسته‌بندی جدید</a>`,
    ),
  );
  bindAdminChrome(root, ctx);

  root.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delete;
      const title = btn.dataset.title ?? '';
      if (!id || btn.disabled) return;
      if (!window.confirm(`دسته‌بندی «${title}» حذف شود؟ نوشته‌های این دسته بدون دسته‌بندی می‌شوند.`)) return;
      btn.disabled = true;
      try {
        await ctx.cms.deleteCategory(id);
        toast('دسته‌بندی حذف شد');
        ctx.rerender();
      } catch (err) {
        btn.disabled = false;
        toast(err instanceof Error ? err.message : 'خطا در حذف', 'error');
      }
    });
  });
}

export async function renderCategoryEditor(root: HTMLElement, ctx: AppContext, id?: string): Promise<void> {
  const category: Category | null = id ? await ctx.cms.getCategory(id) : null;

  const body = html`
    <form id="category-form" class="editor-narrow" novalidate>
      <p class="form-error" role="alert"></p>
      <div class="card">
        <div class="field" data-field="name">
          <label for="name">نام دسته‌بندی</label>
          <input id="name" name="name" value="${category?.name ?? ''}" maxlength="100" required placeholder="مثلاً: فناوری">
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="slug">
          <label for="slug">نامک (Slug)</label>
          <input id="slug" name="slug" dir="ltr" value="${category?.slug ?? ''}" maxlength="100" placeholder="technology">
          <span class="field-hint">اگر خالی بماند از نام ساخته می‌شود.</span>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="description">
          <label for="description">توضیحات</label>
          <textarea id="description" name="description" rows="3" maxlength="500" placeholder="توضیح کوتاه درباره این دسته‌بندی (اختیاری)">${category?.description ?? ''}</textarea>
          <span class="field-error"></span>
        </div>
        <div class="editor-actions editor-actions-row">
          <button class="btn btn-primary" type="submit">${category ? 'ذخیره تغییرات' : 'ایجاد دسته‌بندی'}</button>
          <a class="btn btn-ghost" href="${buildPath('/admin/categories')}">انصراف</a>
          ${category
            ? html`<button class="btn btn-danger-ghost push-end" type="button" data-delete="${category.id}" data-title="${category.name}">حذف دسته‌بندی</button>`
            : ''}
        </div>
      </div>
    </form>`;

  setHtml(
    root,
    adminLayout(
      ctx,
      'categories',
      category ? 'ویرایش دسته‌بندی' : 'دسته‌بندی جدید',
      body,
      html`<a class="btn btn-sm btn-ghost" href="${buildPath('/admin/categories')}">بازگشت به لیست</a>`,
    ),
  );
  bindAdminChrome(root, ctx);

  const form = root.querySelector<HTMLFormElement>('#category-form');
  if (!form) return;

  const nameInput = form.querySelector<HTMLInputElement>('#name');
  const slugInput = form.querySelector<HTMLInputElement>('#slug');
  let slugTouched = Boolean(category);
  slugInput?.addEventListener('input', () => {
    slugTouched = true;
  });
  nameInput?.addEventListener('input', () => {
    if (!slugTouched && slugInput) slugInput.value = slugify(nameInput.value);
  });

  form.querySelector<HTMLButtonElement>('[data-delete]')?.addEventListener('click', async (event) => {
    if (!category) return;
    if (!window.confirm(`دسته‌بندی «${category.name}» حذف شود؟ نوشته‌های این دسته بدون دسته می‌شوند.`)) return;
    const btn = event.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    try {
      await ctx.cms.deleteCategory(category.id);
      toast('دسته‌بندی حذف شد');
      ctx.navigate('/admin/categories');
    } catch (err) {
      btn.disabled = false;
      toast(err instanceof Error ? err.message : 'خطا در حذف', 'error');
    }
  });

  bindSubmit(form, async () => {
    const name = fieldValue(form, 'name').trim();
    if (!name) {
      toast('نام دسته‌بندی را وارد کنید', 'error');
      nameInput?.focus();
      return;
    }
    const slug = await ctx.cms.uniqueSlug('categories', fieldValue(form, 'slug').trim() || name, category?.id);
    const input: CategoryInput = {
      name,
      slug,
      description: fieldValue(form, 'description').trim(),
    };
    if (category) {
      await ctx.cms.updateCategory(category.id, input);
      toast('تغییرات ذخیره شد');
      ctx.navigate('/admin/categories');
    } else {
      await ctx.cms.createCategory(input);
      toast('دسته‌بندی ایجاد شد');
      ctx.navigate('/admin/categories');
    }
  });
}

// ── Media library ───────────────────────────────────────────────────────────

export async function renderMediaList(root: HTMLElement, ctx: AppContext): Promise<void> {
  const media = await ctx.cms.listMedia({ limit: 100 });

  const grid = media.items.length
    ? html`<div class="media-library">
        ${media.items.map((item) => {
          const statusLabel = item.status === 'ready' ? 'آماده' : item.status === 'failed' ? 'ناموفق' : 'در حال پردازش';
          const statusClass = item.status === 'ready' ? 'badge-green' : item.status === 'failed' ? 'badge-amber' : 'badge-soft';
          return html`<article class="media-card card">
            <div class="media-thumb">
              ${item.status === 'ready' && item.url
                ? html`<img src="${item.url}" alt="${item.alt}" loading="lazy">`
                : html`<span class="muted">بدون پیش‌نمایش</span>`}
            </div>
            <div class="media-info">
              <strong class="media-name" title="${item.filename}">${item.filename}</strong>
              <span class="muted media-meta">
                ${item.width && item.height ? `${item.width}×${item.height}` : '—'} · ${formatBytes(item.size_bytes)} · ${formatDate(item.created_at)}
              </span>
              <span class="badge ${statusClass}">${statusLabel}</span>
              ${item.error ? html`<span class="media-error">${item.error}</span>` : ''}
              <div class="media-actions">
                <button class="btn btn-sm btn-outline" type="button" data-copy-url="${item.url}"${item.url ? '' : raw(' disabled')}>کپی نشانی</button>
                <button class="btn btn-sm btn-danger-ghost" type="button" data-delete-media="${item.id}" data-title="${item.filename}">حذف</button>
              </div>
            </div>
          </article>`;
        })}
      </div>`
    : emptyState('هنوز تصویری بارگذاری نشده', 'اولین تصویر خود را بارگذاری کنید؛ خروجی به WebP بهینه تبدیل می‌شود.');

  const body = html`
    <form id="media-upload-form" class="card media-upload-bar">
      <div class="field" data-field="file">
        <label for="media-file">بارگذاری تصویر جدید</label>
        <input id="media-file" name="file" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" required>
        <span class="field-hint" id="media-upload-status" role="status">حداکثر ۵ مگابایت؛ خروجی به WebP بهینه تبدیل می‌شود.</span>
      </div>
      <button class="btn btn-primary" type="submit">بارگذاری</button>
    </form>
    <section class="card">
      <div class="card-head">
        <h2>تصاویر (${media.total.toLocaleString('fa-IR')})</h2>
      </div>
      ${grid}
    </section>`;

  setHtml(root, adminLayout(ctx, 'media', 'کتابخانه رسانه', body));
  bindAdminChrome(root, ctx);

  root.querySelectorAll<HTMLButtonElement>('[data-copy-url]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const url = btn.dataset.copyUrl;
      if (!url) return;
      try {
        await copyText(url);
        toast('نشانی تصویر کپی شد');
      } catch {
        toast('کپی نشانی ناموفق بود', 'error');
      }
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-delete-media]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.deleteMedia;
      const title = btn.dataset.title ?? '';
      if (!id || btn.disabled) return;
      if (!window.confirm(`تصویر «${title}» حذف شود؟ نوشته‌هایی که از آن استفاده می‌کنند ممکن است تصویرشان نمایش داده نشود.`)) return;
      btn.disabled = true;
      try {
        await ctx.cms.deleteMedia(id);
        toast('تصویر حذف شد');
        ctx.rerender();
      } catch (err) {
        btn.disabled = false;
        toast(err instanceof Error ? err.message : 'خطا در حذف', 'error');
      }
    });
  });

  const uploadForm = root.querySelector<HTMLFormElement>('#media-upload-form');
  uploadForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = uploadForm.querySelector<HTMLInputElement>('#media-file');
    const status = uploadForm.querySelector<HTMLElement>('#media-upload-status');
    const button = uploadForm.querySelector<HTMLButtonElement>('button[type="submit"]');
    const file = input?.files?.[0];
    if (!file) {
      toast('یک تصویر انتخاب کنید', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast('حجم تصویر نباید بیشتر از ۵ مگابایت باشد', 'error');
      return;
    }
    if (button) button.disabled = true;
    if (status) status.textContent = 'در حال بارگذاری و بهینه‌سازی تصویر…';
    try {
      await ctx.cms.uploadMedia(file);
      toast('تصویر بارگذاری شد');
      ctx.rerender();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'بارگذاری تصویر ناموفق بود';
      if (status) status.textContent = message;
      toast(message, 'error');
      if (button) button.disabled = false;
    }
  });
}

// ── Settings ────────────────────────────────────────────────────────────────

export async function renderSettings(root: HTMLElement, ctx: AppContext): Promise<void> {
  const settings = await ctx.cms.getSettings();
  ctx.setSettings(settings);
  const user = ctx.session?.user;

  const body: SafeHtml = html`
    <form id="settings-form" class="editor-narrow" novalidate>
      <p class="form-error" role="alert"></p>
      <div class="card">
        <h2>اطلاعات سایت</h2>
        <div class="field" data-field="site_title">
          <label for="site_title">نام سایت</label>
          <input id="site_title" name="site_title" value="${settings.site_title}" maxlength="150" required>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="tagline">
          <label for="tagline">شعار سایت</label>
          <input id="tagline" name="tagline" value="${settings.tagline}" maxlength="300" placeholder="یک جمله کوتاه درباره سایت">
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="description">
          <label for="description">توضیحات</label>
          <textarea id="description" name="description" rows="3" maxlength="2000" placeholder="معرفی کوتاه سایت که در صفحه اصلی و توضیحات سئو نمایش داده می‌شود">${settings.description}</textarea>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="footer_text">
          <label for="footer_text">متن پابرگ (Footer)</label>
          <input id="footer_text" name="footer_text" value="${settings.footer_text}" maxlength="500" placeholder="مثلاً: © ۱۴۰۵ همه حقوق محفوظ است.">
          <span class="field-error"></span>
        </div>
      </div>
      <div class="card">
        <h2>سئو و موتورهای جستجو</h2>
        <div class="field" data-field="site_url">
          <label for="site_url">نشانی کامل سایت</label>
          <input id="site_url" name="site_url" dir="ltr" value="${settings.site_url}" maxlength="500" placeholder="https://ifekri.github.io/githubCMS">
          <span class="field-hint">بدون اسلش انتهایی؛ مبنای canonical، نقشه سایت (sitemap.xml)، RSS و داده‌های ساختاریافته است.</span>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="og_image">
          <label for="og_image">تصویر پیش‌فرض اشتراک‌گذاری (Open Graph)</label>
          <input id="og_image" name="og_image" dir="ltr" value="${settings.og_image}" maxlength="2000" placeholder="https://example.com/cover.jpg">
          <span class="field-hint">برای شبکه‌های اجتماعی؛ اندازه پیشنهادی ۱۲۰۰×۶۳۰ پیکسل.</span>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="keywords">
          <label for="keywords">کلیدواژه‌ها</label>
          <input id="keywords" name="keywords" value="${settings.keywords}" maxlength="500" placeholder="فناوری، برنامه‌نویسی، طراحی وب">
          <span class="field-hint">با ویرگول جدا کنید؛ برچسب‌های هر نوشته به‌طور خودکار اضافه می‌شوند.</span>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="google_verification">
          <label for="google_verification">کد تأیید Google Search Console</label>
          <input id="google_verification" name="google_verification" dir="ltr" value="${settings.google_verification}" maxlength="200" placeholder="content مقدار google-site-verification">
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="bing_verification">
          <label for="bing_verification">کد تأیید Bing Webmaster Tools</label>
          <input id="bing_verification" name="bing_verification" dir="ltr" value="${settings.bing_verification}" maxlength="200" placeholder="content مقدار msvalidate.01">
          <span class="field-error"></span>
        </div>
        <div class="editor-actions">
          <button class="btn btn-primary" type="submit">ذخیره تنظیمات</button>
        </div>
      </div>
    </form>
    <div class="card settings-info">
      <h2>اطلاعات اتصال</h2>
      <dl class="info-list">
        <div><dt>سرور API</dt><dd dir="ltr">${ctx.cms.api.baseUrl}</dd></div>
        <div><dt>حساب کاربری</dt><dd>${user?.name || '—'} <span class="muted" dir="ltr">(${user?.email ?? '—'})</span></dd></div>
        <div><dt>نقش</dt><dd>${user?.role === 'admin' ? 'مدیر' : 'نویسنده'}</dd></div>
      </dl>
      <p class="field-hint">آدرس سرور API از فایل <code dir="ltr">public/token.json</code> خوانده می‌شود و بدون نیاز به ساخت دوباره قابل تغییر است. اطلاعات محرمانه پایگاه‌داده فقط روی سرور API نگهداری می‌شود.</p>
    </div>`;

  setHtml(root, adminLayout(ctx, 'settings', 'تنظیمات', body));
  bindAdminChrome(root, ctx);

  const form = root.querySelector<HTMLFormElement>('#settings-form');
  if (!form) return;
  bindSubmit(form, async () => {
    const site_title = fieldValue(form, 'site_title').trim();
    if (!site_title) {
      toast('نام سایت را وارد کنید', 'error');
      return;
    }
    const saved = await ctx.cms.saveSettings({
      site_title,
      tagline: fieldValue(form, 'tagline').trim(),
      description: fieldValue(form, 'description').trim(),
      footer_text: fieldValue(form, 'footer_text').trim(),
      site_url: fieldValue(form, 'site_url').trim(),
      og_image: fieldValue(form, 'og_image').trim(),
      keywords: fieldValue(form, 'keywords').trim(),
      google_verification: fieldValue(form, 'google_verification').trim(),
      bing_verification: fieldValue(form, 'bing_verification').trim(),
    });
    ctx.setSettings(saved);
    toast('تنظیمات ذخیره شد');
    ctx.rerender();
  });
}
