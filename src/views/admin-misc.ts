import type { AppContext } from '../context.ts';
import { truncate } from '../lib/format.ts';
import { bindSubmit, fieldValue } from '../lib/forms.ts';
import { html, setHtml } from '../lib/html.ts';
import { buildHash, type ParsedRoute } from '../lib/router.ts';
import { slugify } from '../lib/slug.ts';
import { toast } from '../lib/toast.ts';
import type { Category, CategoryInput } from '../types.ts';
import { adminLayout, bindAdminChrome } from './admin.ts';
import { emptyState } from './components.ts';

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
                    <a class="table-title" href="${buildHash(`/admin/categories/${c.id}`)}">${c.name}</a>
                    <div class="table-sub muted" dir="ltr">/${c.slug}</div>
                  </td>
                  <td class="muted">${c.description ? truncate(c.description, 70) : '—'}</td>
                  <td class="cell-actions">
                    <a class="btn btn-sm btn-outline" href="${buildHash(`/admin/categories/${c.id}`)}">ویرایش</a>
                    <a class="btn btn-sm btn-ghost" href="${buildHash(`/category/${encodeURIComponent(c.slug)}`)}" target="_blank" rel="noopener">مشاهده</a>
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
        html`<a class="btn btn-primary" href="#/admin/categories/new">دسته‌بندی جدید</a>`,
      );

  setHtml(
    root,
    adminLayout(
      ctx,
      'categories',
      'دسته‌بندی‌ها',
      html`<section class="card">${table}</section>`,
      html`<a class="btn btn-primary" href="#/admin/categories/new">دسته‌بندی جدید</a>`,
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
          <a class="btn btn-ghost" href="#/admin/categories">انصراف</a>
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
      html`<a class="btn btn-sm btn-ghost" href="#/admin/categories">بازگشت به لیست</a>`,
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
    if (!window.confirm(`دسته‌بندی «${category.name}» حذف شود؟ نوشته‌های این دسته بدون دسته‌بندی می‌شوند.`)) return;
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

// ── Settings ────────────────────────────────────────────────────────────────

export async function renderSettings(root: HTMLElement, ctx: AppContext): Promise<void> {
  const settings = await ctx.cms.getSettings();
  ctx.setSettings(settings);
  const user = ctx.session?.user;

  const body = html`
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
          <textarea id="description" name="description" rows="3" maxlength="2000" placeholder="معرفی کوتاه سایت که در صفحه اصلی نمایش داده می‌شود">${settings.description}</textarea>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="footer_text">
          <label for="footer_text">متن پابرگ (Footer)</label>
          <input id="footer_text" name="footer_text" value="${settings.footer_text}" maxlength="500" placeholder="مثلاً: © ۱۴۰۵ همه حقوق محفوظ است.">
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
    });
    ctx.setSettings(saved);
    toast('تنظیمات ذخیره شد');
    ctx.rerender();
  });
}
