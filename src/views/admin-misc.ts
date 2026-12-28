import type { AppContext } from '../context.ts';
import { copyText } from '../lib/clipboard.ts';
import { formatDate, formatNumber, truncate } from '../lib/format.ts';
import { bindSubmit, fieldValue } from '../lib/forms.ts';
import { html, raw, setHtml, type SafeHtml } from '../lib/html.ts';
import { langOf, translator, type Translator } from '../lib/i18n.ts';
import { buildPath, type ParsedRoute } from '../lib/router.ts';
import { slugify } from '../lib/slug.ts';
import { toast } from '../lib/toast.ts';
import type { Category, CategoryInput, Language } from '../types.ts';
import { adminLayout, bindAdminChrome } from './admin.ts';
import { emptyState } from './components.ts';

function formatBytes(bytes: number, lang: Language, t: Translator): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return `0 ${t('admin.unitKb')}`;
  if (bytes < 1024 * 1024) return `${formatNumber(Math.max(1, Math.round(bytes / 1024)), lang)} ${t('admin.unitKb')}`;
  return `${formatNumber(bytes / (1024 * 1024), lang, { maximumFractionDigits: 1 })} ${t('admin.unitMb')}`;
}

// ── Categories ──────────────────────────────────────────────────────────────

export async function renderCategoryList(root: HTMLElement, ctx: AppContext, _route: ParsedRoute): Promise<void> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const categories = await ctx.cms.listCategories({ limit: 100, sort: 'name', order: 'asc' });

  const table = categories.items.length
    ? html`<div class="table-wrap">
        <table class="table">
          <thead><tr><th>${t('admin.name')}</th><th>${t('admin.description')}</th><th><span class="sr-only">${t('admin.actions')}</span></th></tr></thead>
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
                    <a class="btn btn-sm btn-outline" href="${buildPath(`/admin/categories/${c.id}`)}">${t('admin.edit')}</a>
                    <a class="btn btn-sm btn-ghost" href="${buildPath(`/category/${encodeURIComponent(c.slug)}`)}" target="_blank" rel="noopener">${t('admin.view')}</a>
                    <button class="btn btn-sm btn-danger-ghost" type="button" data-delete="${c.id}" data-title="${c.name}">${t('admin.delete')}</button>
                  </td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`
    : emptyState(
        t('admin.categoriesEmptyTitle'),
        t('admin.categoriesEmptyHint'),
        html`<a class="btn btn-primary" href="${buildPath('/admin/categories/new')}">${t('admin.newCategory')}</a>`,
      );

  setHtml(
    root,
    adminLayout(
      ctx,
      'categories',
      t('admin.categories'),
      html`<section class="card">${table}</section>`,
      html`<a class="btn btn-primary" href="${buildPath('/admin/categories/new')}">${t('admin.newCategory')}</a>`,
    ),
  );
  bindAdminChrome(root, ctx);

  root.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delete;
      const title = btn.dataset.title ?? '';
      if (!id || btn.disabled) return;
      if (!window.confirm(t('admin.categoryConfirmDelete', { name: title }))) return;
      btn.disabled = true;
      try {
        await ctx.cms.deleteCategory(id);
        toast(t('admin.categoryDeleted'));
        ctx.rerender();
      } catch (err) {
        btn.disabled = false;
        toast(err instanceof Error ? err.message : t('admin.deleteFailed'), 'error');
      }
    });
  });
}

export async function renderCategoryEditor(root: HTMLElement, ctx: AppContext, id?: string): Promise<void> {
  const t = translator(langOf(ctx.settings));
  const category: Category | null = id ? await ctx.cms.getCategory(id) : null;

  const body = html`
    <form id="category-form" class="editor-narrow" novalidate>
      <p class="form-error" role="alert"></p>
      <div class="card">
        <div class="field" data-field="name">
          <label for="name">${t('admin.categoryName')}</label>
          <input id="name" name="name" value="${category?.name ?? ''}" maxlength="100" required placeholder="${t('admin.categoryNamePlaceholder')}">
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="slug">
          <label for="slug">${t('admin.slug')}</label>
          <input id="slug" name="slug" dir="ltr" value="${category?.slug ?? ''}" maxlength="100" placeholder="technology">
          <span class="field-hint">${t('admin.slugHintShort')}</span>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="description">
          <label for="description">${t('admin.description')}</label>
          <textarea id="description" name="description" rows="3" maxlength="500" placeholder="${t('admin.categoryDescPlaceholder')}">${category?.description ?? ''}</textarea>
          <span class="field-error"></span>
        </div>
        <div class="editor-actions editor-actions-row">
          <button class="btn btn-primary" type="submit">${category ? t('admin.save') : t('admin.createCategory')}</button>
          <a class="btn btn-ghost" href="${buildPath('/admin/categories')}">${t('admin.cancel')}</a>
          ${category
            ? html`<button class="btn btn-danger-ghost push-end" type="button" data-delete="${category.id}" data-title="${category.name}">${t('admin.deleteCategory')}</button>`
            : ''}
        </div>
      </div>
    </form>`;

  setHtml(
    root,
    adminLayout(
      ctx,
      'categories',
      category ? t('admin.editCategory') : t('admin.newCategory'),
      body,
      html`<a class="btn btn-sm btn-ghost" href="${buildPath('/admin/categories')}">${t('admin.backToList')}</a>`,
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
    if (!window.confirm(t('admin.categoryConfirmDelete', { name: category.name }))) return;
    const btn = event.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    try {
      await ctx.cms.deleteCategory(category.id);
      toast(t('admin.categoryDeleted'));
      ctx.navigate('/admin/categories');
    } catch (err) {
      btn.disabled = false;
      toast(err instanceof Error ? err.message : t('admin.deleteFailed'), 'error');
    }
  });

  bindSubmit(form, async () => {
    const name = fieldValue(form, 'name').trim();
    if (!name) {
      toast(t('admin.categoryNameRequired'), 'error');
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
      toast(t('admin.saved'));
      ctx.navigate('/admin/categories');
    } else {
      await ctx.cms.createCategory(input);
      toast(t('admin.categoryCreated'));
      ctx.navigate('/admin/categories');
    }
  });
}

// ── Media library ───────────────────────────────────────────────────────────

export async function renderMediaList(root: HTMLElement, ctx: AppContext): Promise<void> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const media = await ctx.cms.listMedia({ limit: 100 });

  const grid = media.items.length
    ? html`<div class="media-library">
        ${media.items.map((item) => {
          const statusLabel = item.status === 'ready' ? t('admin.mediaReady') : item.status === 'failed' ? t('admin.mediaFailed') : t('admin.mediaPending');
          const statusClass = item.status === 'ready' ? 'badge-green' : item.status === 'failed' ? 'badge-amber' : 'badge-soft';
          return html`<article class="media-card card">
            <div class="media-thumb">
              ${item.status === 'ready' && item.url
                ? html`<img src="${item.url}" alt="${item.alt}" loading="lazy">`
                : html`<span class="muted">${t('admin.noPreview')}</span>`}
            </div>
            <div class="media-info">
              <strong class="media-name" title="${item.filename}">${item.filename}</strong>
              <span class="muted media-meta">
                ${item.width && item.height ? `${formatNumber(item.width, lang)}×${formatNumber(item.height, lang)}` : '—'} · ${formatBytes(item.size_bytes, lang, t)} · ${formatDate(item.created_at, false, lang)}
              </span>
              <span class="badge ${statusClass}">${statusLabel}</span>
              ${item.error ? html`<span class="media-error">${item.error}</span>` : ''}
              <div class="media-actions">
                <button class="btn btn-sm btn-outline" type="button" data-copy-url="${item.url}"${item.url ? '' : raw(' disabled')}>${t('admin.copyUrl')}</button>
                <button class="btn btn-sm btn-danger-ghost" type="button" data-delete-media="${item.id}" data-title="${item.filename}">${t('admin.delete')}</button>
              </div>
            </div>
          </article>`;
        })}
      </div>`
    : emptyState(t('admin.mediaEmptyTitle'), t('admin.mediaEmptyHint'));

  const body = html`
    <form id="media-upload-form" class="card media-upload-bar">
      <div class="field" data-field="file">
        <label for="media-file">${t('admin.uploadNewImage')}</label>
        <input id="media-file" name="file" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" required>
        <span class="field-hint" id="media-upload-status" role="status">${t('admin.uploadHint')}</span>
      </div>
      <button class="btn btn-primary" type="submit">${t('admin.upload')}</button>
    </form>
    <section class="card">
      <div class="card-head">
        <h2>${t('admin.images', { count: formatNumber(media.total, lang) })}</h2>
      </div>
      ${grid}
    </section>`;

  setHtml(root, adminLayout(ctx, 'media', t('admin.mediaLibrary'), body));
  bindAdminChrome(root, ctx);

  root.querySelectorAll<HTMLButtonElement>('[data-copy-url]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const url = btn.dataset.copyUrl;
      if (!url) return;
      try {
        await copyText(url);
        toast(t('admin.urlCopied'));
      } catch {
        toast(t('common.copyFailed'), 'error');
      }
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-delete-media]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.deleteMedia;
      const title = btn.dataset.title ?? '';
      if (!id || btn.disabled) return;
      if (!window.confirm(t('admin.deleteImageConfirm', { name: title }))) return;
      btn.disabled = true;
      try {
        await ctx.cms.deleteMedia(id);
        toast(t('admin.imageDeleted'));
        ctx.rerender();
      } catch (err) {
        btn.disabled = false;
        toast(err instanceof Error ? err.message : t('admin.deleteFailed'), 'error');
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
      toast(t('admin.imageRequired'), 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast(t('admin.imageTooLarge'), 'error');
      return;
    }
    if (button) button.disabled = true;
    if (status) status.textContent = t('admin.uploading');
    try {
      await ctx.cms.uploadMedia(file);
      toast(t('admin.imageUploaded'));
      ctx.rerender();
    } catch (err) {
      const message = err instanceof Error ? err.message : t('admin.imageUploadFailed');
      if (status) status.textContent = message;
      toast(message, 'error');
      if (button) button.disabled = false;
    }
  });
}

// ── Settings ────────────────────────────────────────────────────────────────

export async function renderSettings(root: HTMLElement, ctx: AppContext): Promise<void> {
  const [settings, access] = await Promise.all([ctx.cms.getSettings(), ctx.cms.getAccess()]);
  ctx.setSettings(settings);
  const lang = langOf(settings);
  const t = translator(lang);
  const user = ctx.session?.user;

  const body: SafeHtml = html`
    <form id="settings-form" class="editor-narrow" novalidate>
      <p class="form-error" role="alert"></p>
      <div class="card">
        <h2>${t('admin.identity')}</h2>
        <div class="field" data-field="language">
          <label for="language">${t('admin.language')}</label>
          <select id="language" name="language">
            <option value="en"${settings.language !== 'fa' ? raw(' selected') : ''}>${t('admin.langEn')}</option>
            <option value="fa"${settings.language === 'fa' ? raw(' selected') : ''}>${t('admin.langFa')}</option>
          </select>
          <span class="field-hint">${t('admin.languageHint')}</span>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="site_title">
          <label for="site_title">${t('admin.siteTitle')}</label>
          <input id="site_title" name="site_title" value="${settings.site_title}" maxlength="150" required>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="tagline">
          <label for="tagline">${t('admin.tagline')}</label>
          <input id="tagline" name="tagline" value="${settings.tagline}" maxlength="300" placeholder="${t('admin.taglinePlaceholder')}">
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="description">
          <label for="description">${t('admin.siteDescription')}</label>
          <textarea id="description" name="description" rows="3" maxlength="2000" placeholder="${t('admin.siteDescriptionPlaceholder')}">${settings.description}</textarea>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="footer_text">
          <label for="footer_text">${t('admin.footerText')}</label>
          <input id="footer_text" name="footer_text" value="${settings.footer_text}" maxlength="500" placeholder="${t('admin.footerPlaceholder')}">
          <span class="field-error"></span>
        </div>
      </div>
      <div class="card">
        <h2>${t('admin.accessSection')}</h2>
        <div class="field" data-field="private_mode">
          <label class="checkbox-label">
            <input id="private_mode" name="private_mode" type="checkbox"${settings.private_mode ? raw(' checked') : ''}>
            <span>${t('admin.privateMode')}</span>
          </label>
          <span class="field-hint">${t('admin.privateModeHint')}</span>
        </div>
        <div class="field" data-field="allow_search_engines">
          <label class="checkbox-label">
            <input id="allow_search_engines" name="allow_search_engines" type="checkbox"${settings.allow_search_engines !== false ? raw(' checked') : ''}>
            <span>${t('admin.allowSearchEngines')}</span>
          </label>
          <span class="field-hint">${t('admin.allowSearchEnginesHint')}</span>
        </div>
        <div class="field" data-field="allowed_ips">
          <label for="allowed_ips">${t('admin.allowedIps')}</label>
          <textarea id="allowed_ips" name="allowed_ips" rows="3" dir="ltr" maxlength="2000" placeholder="1.2.3.4">${settings.allowed_ips}</textarea>
          <span class="field-hint">${t('admin.allowedIpsHint')}</span>
          <span class="field-error"></span>
        </div>
        <div class="ip-helper">
          <span class="muted">${t('admin.currentIp')}:</span>
          <code dir="ltr">${access.client_ip || t('admin.noCurrentIp')}</code>
          ${access.client_ip ? html`<button type="button" class="btn btn-ghost btn-sm" data-add-current-ip>${t('admin.addCurrentIp')}</button>` : ''}
        </div>
        <p class="field-hint">${t('admin.accessRebuildNote')}</p>
      </div>
      <div class="card">
        <h2>${t('admin.seoSection')}</h2>
        <div class="field" data-field="site_url">
          <label for="site_url">${t('admin.siteUrl')}</label>
          <input id="site_url" name="site_url" dir="ltr" value="${settings.site_url}" maxlength="500" placeholder="https://ifekri.github.io/githubCMS">
          <span class="field-hint">${t('admin.siteUrlHint')}</span>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="og_image">
          <label for="og_image">${t('admin.ogImage')}</label>
          <input id="og_image" name="og_image" dir="ltr" value="${settings.og_image}" maxlength="2000" placeholder="https://example.com/cover.jpg">
          <span class="field-hint">${t('admin.ogImageHint')}</span>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="keywords">
          <label for="keywords">${t('admin.keywords')}</label>
          <input id="keywords" name="keywords" value="${settings.keywords}" maxlength="500" placeholder="${t('admin.keywordsPlaceholder')}">
          <span class="field-hint">${t('admin.keywordsHint')}</span>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="google_verification">
          <label for="google_verification">${t('admin.googleVerification')}</label>
          <input id="google_verification" name="google_verification" dir="ltr" value="${settings.google_verification}" maxlength="200" placeholder="${t('admin.googleVerificationPlaceholder')}">
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="bing_verification">
          <label for="bing_verification">${t('admin.bingVerification')}</label>
          <input id="bing_verification" name="bing_verification" dir="ltr" value="${settings.bing_verification}" maxlength="200" placeholder="${t('admin.bingVerificationPlaceholder')}">
          <span class="field-error"></span>
        </div>
        <div class="editor-actions">
          <button class="btn btn-primary" type="submit">${t('admin.saveSettings')}</button>
        </div>
      </div>
    </form>
    <div class="card settings-info">
      <h2>${t('admin.connectionInfo')}</h2>
      <dl class="info-list">
        <div><dt>${t('admin.apiServer')}</dt><dd dir="ltr">${ctx.cms.api.baseUrl}</dd></div>
        <div><dt>${t('admin.account')}</dt><dd>${user?.name || '—'} <span class="muted" dir="ltr">(${user?.email ?? '—'})</span></dd></div>
        <div><dt>${t('admin.role')}</dt><dd>${user?.role === 'admin' ? t('admin.roleAdmin') : t('admin.roleEditor')}</dd></div>
      </dl>
      <p class="field-hint">${t('admin.connectionHint')}</p>
    </div>`;

  setHtml(root, adminLayout(ctx, 'settings', t('admin.settings'), body));
  bindAdminChrome(root, ctx);

  const form = root.querySelector<HTMLFormElement>('#settings-form');
  if (!form) return;
  root.querySelector<HTMLButtonElement>('[data-add-current-ip]')?.addEventListener('click', () => {
    const area = form.querySelector<HTMLTextAreaElement>('#allowed_ips');
    if (!area || !access.client_ip) return;
    const entries = area.value.split(/[\s,;]+/).filter(Boolean);
    if (!entries.includes(access.client_ip)) entries.push(access.client_ip);
    area.value = entries.join('\n');
    area.focus();
  });
  bindSubmit(form, async () => {
    const site_title = fieldValue(form, 'site_title').trim();
    if (!site_title) {
      toast(t('admin.siteTitleRequired'), 'error');
      return;
    }
    const saved = await ctx.cms.saveSettings({
      language: fieldValue(form, 'language') === 'fa' ? 'fa' : 'en',
      site_title,
      tagline: fieldValue(form, 'tagline').trim(),
      description: fieldValue(form, 'description').trim(),
      footer_text: fieldValue(form, 'footer_text').trim(),
      private_mode: form.querySelector<HTMLInputElement>('#private_mode')?.checked ?? false,
      allow_search_engines: form.querySelector<HTMLInputElement>('#allow_search_engines')?.checked ?? true,
      allowed_ips: fieldValue(form, 'allowed_ips').trim(),
      site_url: fieldValue(form, 'site_url').trim(),
      og_image: fieldValue(form, 'og_image').trim(),
      keywords: fieldValue(form, 'keywords').trim(),
      google_verification: fieldValue(form, 'google_verification').trim(),
      bing_verification: fieldValue(form, 'bing_verification').trim(),
    });
    ctx.setSettings(saved);
    toast(translator(langOf(saved))('admin.settingsSaved'));
    ctx.rerender();
  });
}
