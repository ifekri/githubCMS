import type { AppContext } from '../context.ts';
import { formatDate, formatNumber, truncate } from '../lib/format.ts';
import { bindSubmit, fieldValue } from '../lib/forms.ts';
import { html, raw, setHtml, type SafeHtml } from '../lib/html.ts';
import { langOf, translator, type Translator } from '../lib/i18n.ts';
import { buildPath, routeWithQuery, type ParsedRoute } from '../lib/router.ts';
import { slugify } from '../lib/slug.ts';
import { toast } from '../lib/toast.ts';
import {
  CURRENCIES,
  type CryptoAddress,
  type CryptoAddressInput,
  type Currency,
  type OrderStatus,
  type Product,
  type ProductInput,
  type Status,
} from '../types.ts';
import { adminLayout, bindAdminChrome } from './admin.ts';
import { emptyState, paginationHtml, statusBadge } from './components.ts';

const PER_PAGE = 10;
const MAX_PRODUCT_FILE_BYTES = 25 * 1024 * 1024;

function parseStatus(value: string | null): Status | undefined {
  return value === 'draft' || value === 'published' ? value : undefined;
}

function parseOrderStatus(value: string | null): OrderStatus | undefined {
  return value === 'pending' || value === 'paid' ? value : undefined;
}

function parsePage(value: string | null): number {
  return Math.max(1, Number.parseInt(value ?? '1', 10) || 1);
}

function parseCurrency(value: string | null): Currency {
  return value === 'TRX' || value === 'ETH' ? value : 'BTC';
}

function currencyBadge(currency: Currency): SafeHtml {
  return html`<span class="badge badge-soft" dir="ltr">${currency}</span>`;
}

function orderBadge(status: OrderStatus, t: Translator): SafeHtml {
  return status === 'paid'
    ? html`<span class="badge badge-green">${t('admin.orderPaid')}</span>`
    : html`<span class="badge badge-amber">${t('admin.orderPending')}</span>`;
}

// ── Products ────────────────────────────────────────────────────────────────

export async function renderProductList(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const status = parseStatus(route.query.get('status'));
  const q = route.query.get('q')?.trim() ?? '';
  const page = parsePage(route.query.get('page'));
  const products = await ctx.cms.listProducts({ status, q, limit: PER_PAGE, offset: (page - 1) * PER_PAGE });
  const totalPages = Math.max(1, Math.ceil(products.total / PER_PAGE));

  const tabs: Array<{ value: Status | undefined; label: string }> = [
    { value: undefined, label: t('admin.statusAll') },
    { value: 'published', label: t('admin.published') },
    { value: 'draft', label: t('admin.draft') },
  ];

  const table = products.items.length
    ? html`<div class="table-wrap">
        <table class="table">
          <thead><tr><th>${t('admin.title')}</th><th>${t('admin.productPrice')}</th><th>${t('admin.orderStatus')}</th><th>${t('admin.updated')}</th><th><span class="sr-only">${t('admin.actions')}</span></th></tr></thead>
          <tbody>
            ${products.items.map(
              (p) =>
                html`<tr>
                  <td>
                    <a class="table-title" href="${buildPath(`/admin/products/${p.id}`)}">${p.title}</a>
                    <div class="table-sub muted" dir="ltr">/${p.slug}</div>
                  </td>
                  <td class="nowrap" dir="ltr">${p.price} ${p.currency}</td>
                  <td>${statusBadge(p.status, t)}</td>
                  <td class="muted nowrap">${formatDate(p.updated_at, false, lang)}</td>
                  <td class="cell-actions">
                    <a class="btn btn-sm btn-outline" href="${buildPath(`/admin/products/${p.id}`)}">${t('admin.edit')}</a>
                    ${p.status === 'published'
                      ? html`<a class="btn btn-sm btn-ghost" href="${buildPath(`/product/${encodeURIComponent(p.slug)}`)}" target="_blank" rel="noopener">${t('admin.view')}</a>`
                      : ''}
                    <button class="btn btn-sm btn-danger-ghost" type="button" data-delete="${p.id}" data-title="${p.title}">${t('admin.delete')}</button>
                  </td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`
    : emptyState(
        q || status ? t('admin.noResultsTitle') : t('admin.productsEmptyTitle'),
        q || status ? t('admin.noResultsHint') : t('admin.productsEmptyHint'),
        q || status ? raw('') : html`<a class="btn btn-primary" href="${buildPath('/admin/products/new')}">${t('admin.newProduct')}</a>`,
      );

  const body = html`
    <div class="list-toolbar">
      <nav class="tabs" aria-label="${t('admin.statusFilter')}">
        ${tabs.map((tab) => html`<a class="tab ${tab.value === status ? 'active' : ''}" href="${buildPath('/admin/products', { status: tab.value, q })}">${tab.label}</a>`)}
      </nav>
      <form class="list-search" data-list-search role="search">
        <input type="search" name="q" value="${q}" placeholder="${t('admin.searchProductsPlaceholder')}" aria-label="${t('admin.search')}">
      </form>
    </div>
    <section class="card">
      ${table}
      ${paginationHtml(page, totalPages, (p) => buildPath('/admin/products', { status, q, page: p > 1 ? p : undefined }), t, lang)}
    </section>`;

  setHtml(
    root,
    adminLayout(ctx, 'products', t('admin.products'), body, html`<a class="btn btn-primary" href="${buildPath('/admin/products/new')}">${t('admin.newProduct')}</a>`),
  );
  bindAdminChrome(root, ctx);

  const form = root.querySelector<HTMLFormElement>('form[data-list-search]');
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    ctx.navigate(routeWithQuery('/admin/products', { status, q: fieldValue(form, 'q').trim() }));
  });
  root.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delete;
      const title = btn.dataset.title ?? '';
      if (!id || btn.disabled) return;
      if (!window.confirm(t('admin.productConfirmDelete', { name: title }))) return;
      btn.disabled = true;
      try {
        await ctx.cms.deleteProduct(id);
        toast(t('admin.productDeleted'));
        ctx.rerender();
      } catch (err) {
        btn.disabled = false;
        toast(err instanceof Error ? err.message : t('admin.deleteFailed'), 'error');
      }
    });
  });
}

export async function renderProductEditor(root: HTMLElement, ctx: AppContext, id?: string): Promise<void> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const product: Product | null = id ? await ctx.cms.getProduct(id) : null;

  const body = html`
    <form id="product-form" class="editor" novalidate>
      <p class="form-error" role="alert"></p>
      <div class="editor-grid">
        <div class="editor-main">
          <div class="card">
            <div class="field" data-field="title">
              <label for="title">${t('admin.title')}</label>
              <input id="title" name="title" class="input-lg" value="${product?.title ?? ''}" maxlength="200" required placeholder="${t('admin.productTitlePlaceholder')}">
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="slug">
              <label for="slug">${t('admin.slug')}</label>
              <input id="slug" name="slug" dir="ltr" value="${product?.slug ?? ''}" maxlength="200" placeholder="product-slug">
              <span class="field-hint">${t('admin.slugHintShort')}</span>
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="description">
              <label for="description">${t('admin.productDescription')}</label>
              <textarea id="description" name="description" rows="10" maxlength="20000" placeholder="${t('admin.productDescriptionPlaceholder')}">${product?.description ?? ''}</textarea>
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
                <option value="draft"${product?.status !== 'published' ? raw(' selected') : ''}>${t('admin.draft')}</option>
                <option value="published"${product?.status === 'published' ? raw(' selected') : ''}>${t('admin.published')}</option>
              </select>
              <span class="field-error"></span>
            </div>
            <div class="editor-actions">
              <button class="btn btn-primary btn-block" type="submit">${id ? t('admin.save') : t('admin.createProduct')}</button>
              ${product?.status === 'published'
                ? html`<a class="btn btn-outline btn-block" href="${buildPath(`/product/${encodeURIComponent(product.slug)}`)}" target="_blank" rel="noopener">${t('admin.viewOnSite')}</a>`
                : ''}
            </div>
            ${product ? html`<p class="muted editor-meta">${t('admin.postUpdatedAt', { date: formatDate(product.updated_at, true, lang) })}</p>` : ''}
          </div>
          <div class="card">
            <h3>${t('admin.productPrice')}</h3>
            <div class="field" data-field="price">
              <label for="price">${t('admin.productPrice')}</label>
              <input id="price" name="price" dir="ltr" inputmode="decimal" value="${product?.price ?? ''}" maxlength="40" required placeholder="${t('admin.productPricePlaceholder')}">
              <span class="field-error"></span>
            </div>
            <div class="field" data-field="currency">
              <label for="currency">${t('admin.productCurrency')}</label>
              <select id="currency" name="currency">
                ${CURRENCIES.map(
                  (c) => html`<option value="${c}"${(product?.currency ?? 'BTC') === c ? raw(' selected') : ''}>${c}</option>`,
                )}
              </select>
              <span class="field-error"></span>
            </div>
          </div>
          <div class="card">
            <h3>${t('admin.productFile')}</h3>
            <div class="field" data-field="file_key">
              <input type="hidden" name="file_key" value="${product?.file_key ?? ''}">
              <input type="hidden" name="file_name" value="${product?.file_name ?? ''}">
              <input type="hidden" name="file_content_type" value="${product?.file_content_type ?? 'application/octet-stream'}">
              <input id="product_file" class="sr-only" type="file">
              <label for="product_file" class="btn btn-sm btn-outline">${t('admin.productFile')}</label>
              <p class="field-hint" id="product-file-status" role="status">
                ${product?.file_key ? t('admin.productFileCurrent', { name: product.file_name || product.file_key }) : t('admin.noFile')}
              </p>
              <p class="field-hint muted">${t('admin.productFileHint')}</p>
              <span class="field-error"></span>
            </div>
          </div>
          <div class="card">
            <h3>${t('admin.productImage')}</h3>
            <div class="field" data-field="image">
              <label for="image">${t('admin.productImage')}</label>
              <input id="image" name="image" dir="ltr" value="${product?.image ?? ''}" maxlength="2000" placeholder="https://example.com/image.jpg">
              <span class="field-hint">${t('admin.productImageHint')}</span>
              <span class="field-error"></span>
            </div>
            <div class="media-upload">
              <input id="image_file" class="sr-only" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif">
              <label for="image_file" class="btn btn-sm btn-outline">${t('admin.uploadImage')}</label>
              <span class="field-hint" id="image-status" role="status">${t('admin.uploadHint')}</span>
            </div>
            <img id="product_preview" class="media-preview" alt="${t('admin.featuredPreviewAlt')}"${product?.image ? '' : raw(' hidden')}>
          </div>
          ${product
            ? html`<button class="btn btn-danger-ghost btn-block" type="button" data-delete="${product.id}" data-title="${product.title}">${t('admin.deleteProduct')}</button>`
            : ''}
        </aside>
      </div>
    </form>`;

  setHtml(
    root,
    adminLayout(
      ctx,
      'products',
      id ? t('admin.editProduct') : t('admin.newProduct'),
      body,
      html`<a class="btn btn-sm btn-ghost" href="${buildPath('/admin/products')}">${t('admin.backToList')}</a>`,
    ),
  );
  bindAdminChrome(root, ctx);

  const form = root.querySelector<HTMLFormElement>('#product-form');
  if (!form) return;

  const titleInput = form.querySelector<HTMLInputElement>('#title');
  const slugInput = form.querySelector<HTMLInputElement>('#slug');
  let slugTouched = Boolean(product);
  slugInput?.addEventListener('input', () => {
    slugTouched = true;
  });
  titleInput?.addEventListener('input', () => {
    if (!slugTouched && slugInput) slugInput.value = slugify(titleInput.value);
  });

  // Paid product file upload: POST /products/file → private `files` bucket.
  const fileInput = form.querySelector<HTMLInputElement>('#product_file');
  const fileStatus = form.querySelector<HTMLElement>('#product-file-status');
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (file.size > MAX_PRODUCT_FILE_BYTES) {
      toast(t('admin.productFileTooLarge'), 'error');
      fileInput.value = '';
      return;
    }
    fileInput.disabled = true;
    if (fileStatus) fileStatus.textContent = t('admin.productFileUploading');
    try {
      const uploaded = await ctx.cms.uploadProductFile(file);
      const keyInput = form.querySelector<HTMLInputElement>('input[name="file_key"]');
      const nameInput = form.querySelector<HTMLInputElement>('input[name="file_name"]');
      const typeInput = form.querySelector<HTMLInputElement>('input[name="file_content_type"]');
      if (keyInput) keyInput.value = uploaded.file_key;
      if (nameInput) nameInput.value = uploaded.file_name;
      if (typeInput) typeInput.value = uploaded.file_content_type;
      if (fileStatus) fileStatus.textContent = t('admin.productFileUploaded', { name: uploaded.file_name });
      toast(t('admin.productFileUploaded', { name: uploaded.file_name }));
    } catch (err) {
      const message = err instanceof Error ? err.message : t('admin.productFileFailed');
      if (fileStatus) fileStatus.textContent = message;
      toast(message, 'error');
    } finally {
      fileInput.disabled = false;
      fileInput.value = '';
    }
  });

  // Product image upload: POST /media → storage trigger → `media` function optimizes to WebP.
  const imageInput = form.querySelector<HTMLInputElement>('#image');
  const imageFile = form.querySelector<HTMLInputElement>('#image_file');
  const imageStatus = form.querySelector<HTMLElement>('#image-status');
  const imagePreview = form.querySelector<HTMLImageElement>('#product_preview');
  const showPreview = (url: string): void => {
    if (!imagePreview) return;
    const value = url.trim();
    imagePreview.hidden = !value;
    if (value) imagePreview.src = value;
    else imagePreview.removeAttribute('src');
  };
  showPreview(product?.image ?? '');
  imageInput?.addEventListener('change', () => showPreview(imageInput.value));
  imageFile?.addEventListener('change', async () => {
    const file = imageFile.files?.[0];
    if (!file || !imageInput) return;
    if (file.size > 5 * 1024 * 1024) {
      toast(t('admin.imageTooLarge'), 'error');
      imageFile.value = '';
      return;
    }
    imageFile.disabled = true;
    if (imageStatus) imageStatus.textContent = t('admin.uploading');
    try {
      const item = await ctx.cms.uploadMedia(file);
      imageInput.value = item.url;
      showPreview(item.url);
      if (imageStatus) {
        imageStatus.textContent = t('admin.imageOptimized', {
          w: formatNumber(item.width ?? 0, lang),
          h: formatNumber(item.height ?? 0, lang),
          kb: formatNumber(Math.max(1, Math.round(item.size_bytes / 1024)), lang),
        });
      }
      toast(t('admin.imageUploaded'));
    } catch (err) {
      const message = err instanceof Error ? err.message : t('admin.imageUploadFailed');
      if (imageStatus) imageStatus.textContent = message;
      toast(message, 'error');
    } finally {
      imageFile.disabled = false;
      imageFile.value = '';
    }
  });

  form.querySelector<HTMLButtonElement>('[data-delete]')?.addEventListener('click', async (event) => {
    if (!product) return;
    if (!window.confirm(t('admin.productConfirmDelete', { name: product.title }))) return;
    const btn = event.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    try {
      await ctx.cms.deleteProduct(product.id);
      toast(t('admin.productDeleted'));
      ctx.navigate('/admin/products');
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
    const slug = await ctx.cms.uniqueSlug('products', fieldValue(form, 'slug').trim() || title, product?.id);
    const input: ProductInput = {
      title,
      slug,
      description: fieldValue(form, 'description'),
      price: fieldValue(form, 'price').trim(),
      currency: parseCurrency(fieldValue(form, 'currency') || null),
      image: fieldValue(form, 'image').trim(),
      file_key: fieldValue(form, 'file_key').trim(),
      file_name: fieldValue(form, 'file_name').trim(),
      file_content_type: fieldValue(form, 'file_content_type').trim() || 'application/octet-stream',
      status: fieldValue(form, 'status') === 'published' ? 'published' : 'draft',
    };
    if (product) {
      await ctx.cms.updateProduct(product.id, input);
      toast(t('admin.saved'));
      ctx.rerender();
    } else {
      const created = await ctx.cms.createProduct(input);
      toast(t('admin.productCreated'));
      ctx.navigate(`/admin/products/${created.id}`);
    }
  });
}

// ── Payment addresses ───────────────────────────────────────────────────────

export async function renderAddressList(root: HTMLElement, ctx: AppContext): Promise<void> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const addresses = await ctx.cms.listAddresses({ limit: 100, sort: 'created_at', order: 'desc' });

  const table = addresses.items.length
    ? html`<div class="table-wrap">
        <table class="table">
          <thead><tr><th>${t('admin.productCurrency')}</th><th>${t('admin.address')}</th><th>${t('admin.addressLabel')}</th><th>${t('admin.status')}</th><th><span class="sr-only">${t('admin.actions')}</span></th></tr></thead>
          <tbody>
            ${addresses.items.map(
              (a) =>
                html`<tr>
                  <td>${currencyBadge(a.currency)}</td>
                  <td><code class="address-cell" dir="ltr" title="${a.address}">${truncate(a.address, 24)}</code></td>
                  <td class="muted">${a.label || '—'}</td>
                  <td>${a.active ? html`<span class="badge badge-green">${t('admin.active')}</span>` : html`<span class="badge badge-soft">${t('admin.inactive')}</span>`}</td>
                  <td class="cell-actions">
                    <a class="btn btn-sm btn-outline" href="${buildPath(`/admin/addresses/${a.id}`)}">${t('admin.edit')}</a>
                    <button class="btn btn-sm btn-danger-ghost" type="button" data-delete="${a.id}" data-address="${a.address}">${t('admin.delete')}</button>
                  </td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`
    : emptyState(
        t('admin.addressesEmptyTitle'),
        t('admin.addressesEmptyHint'),
        html`<a class="btn btn-primary" href="${buildPath('/admin/addresses/new')}">${t('admin.newAddress')}</a>`,
      );

  setHtml(
    root,
    adminLayout(
      ctx,
      'addresses',
      t('admin.addresses'),
      html`<section class="card">${table}</section>`,
      html`<a class="btn btn-primary" href="${buildPath('/admin/addresses/new')}">${t('admin.newAddress')}</a>`,
    ),
  );
  bindAdminChrome(root, ctx);

  root.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delete;
      const address = btn.dataset.address ?? '';
      if (!id || btn.disabled) return;
      if (!window.confirm(t('admin.addressConfirmDelete', { address }))) return;
      btn.disabled = true;
      try {
        await ctx.cms.deleteAddress(id);
        toast(t('admin.addressDeleted'));
        ctx.rerender();
      } catch (err) {
        btn.disabled = false;
        toast(err instanceof Error ? err.message : t('admin.deleteFailed'), 'error');
      }
    });
  });
}

export async function renderAddressEditor(root: HTMLElement, ctx: AppContext, id?: string): Promise<void> {
  const t = translator(langOf(ctx.settings));
  const address: CryptoAddress | null = id ? await ctx.cms.getAddress(id) : null;

  const body = html`
    <form id="address-form" class="editor-narrow" novalidate>
      <p class="form-error" role="alert"></p>
      <div class="card">
        <div class="field" data-field="currency">
          <label for="currency">${t('admin.productCurrency')}</label>
          <select id="currency" name="currency">
            ${CURRENCIES.map(
              (c) => html`<option value="${c}"${(address?.currency ?? 'BTC') === c ? raw(' selected') : ''}>${c}</option>`,
            )}
          </select>
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="address">
          <label for="address">${t('admin.address')}</label>
          <input id="address" name="address" dir="ltr" value="${address?.address ?? ''}" maxlength="120" required placeholder="${t('admin.addressPlaceholder')}" autocomplete="off" spellcheck="false">
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="label">
          <label for="label">${t('admin.addressLabel')}</label>
          <input id="label" name="label" value="${address?.label ?? ''}" maxlength="100" placeholder="${t('admin.addressLabelPlaceholder')}">
          <span class="field-error"></span>
        </div>
        <div class="field" data-field="active">
          <label class="checkbox-label">
            <input id="active" name="active" type="checkbox"${address?.active !== false ? raw(' checked') : ''}>
            <span>${t('admin.addressActive')}</span>
          </label>
          <span class="field-error"></span>
        </div>
        <div class="editor-actions editor-actions-row">
          <button class="btn btn-primary" type="submit">${address ? t('admin.save') : t('admin.createAddress')}</button>
          <a class="btn btn-ghost" href="${buildPath('/admin/addresses')}">${t('admin.cancel')}</a>
          ${address
            ? html`<button class="btn btn-danger-ghost push-end" type="button" data-delete="${address.id}" data-address="${address.address}">${t('admin.delete')}</button>`
            : ''}
        </div>
      </div>
    </form>`;

  setHtml(
    root,
    adminLayout(
      ctx,
      'addresses',
      address ? t('admin.editAddress') : t('admin.newAddress'),
      body,
      html`<a class="btn btn-sm btn-ghost" href="${buildPath('/admin/addresses')}">${t('admin.backToList')}</a>`,
    ),
  );
  bindAdminChrome(root, ctx);

  const form = root.querySelector<HTMLFormElement>('#address-form');
  if (!form) return;

  form.querySelector<HTMLButtonElement>('[data-delete]')?.addEventListener('click', async (event) => {
    if (!address) return;
    if (!window.confirm(t('admin.addressConfirmDelete', { address: address.address }))) return;
    const btn = event.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    try {
      await ctx.cms.deleteAddress(address.id);
      toast(t('admin.addressDeleted'));
      ctx.navigate('/admin/addresses');
    } catch (err) {
      btn.disabled = false;
      toast(err instanceof Error ? err.message : t('admin.deleteFailed'), 'error');
    }
  });

  bindSubmit(form, async () => {
    const addressValue = fieldValue(form, 'address').trim();
    const input: CryptoAddressInput = {
      currency: parseCurrency(fieldValue(form, 'currency') || null),
      address: addressValue,
      label: fieldValue(form, 'label').trim(),
      active: form.querySelector<HTMLInputElement>('#active')?.checked ?? true,
    };
    if (address) {
      await ctx.cms.updateAddress(address.id, input);
      toast(t('admin.saved'));
      ctx.navigate('/admin/addresses');
    } else {
      await ctx.cms.createAddress(input);
      toast(t('admin.addressCreated'));
      ctx.navigate('/admin/addresses');
    }
  });
}

// ── Orders ──────────────────────────────────────────────────────────────────

export async function renderOrderList(root: HTMLElement, ctx: AppContext, route: ParsedRoute): Promise<void> {
  const lang = langOf(ctx.settings);
  const t = translator(lang);
  const status = parseOrderStatus(route.query.get('status'));
  const page = parsePage(route.query.get('page'));
  const orders = await ctx.cms.listOrders({ status, limit: PER_PAGE, offset: (page - 1) * PER_PAGE });
  const totalPages = Math.max(1, Math.ceil(orders.total / PER_PAGE));

  const tabs: Array<{ value: OrderStatus | undefined; label: string }> = [
    { value: undefined, label: t('admin.statusAll') },
    { value: 'pending', label: t('admin.orderPending') },
    { value: 'paid', label: t('admin.orderPaid') },
  ];

  const table = orders.items.length
    ? html`<div class="table-wrap">
        <table class="table">
          <thead><tr><th>${t('admin.orderProduct')}</th><th>${t('admin.customer')}</th><th>${t('admin.orderAmount')}</th><th>${t('admin.orderStatus')}</th><th>${t('admin.orderDate')}</th><th><span class="sr-only">${t('admin.actions')}</span></th></tr></thead>
          <tbody>
            ${orders.items.map(
              (o) =>
                html`<tr>
                  <td>
                    <span class="table-title">${o.product_title}</span>
                    <div class="table-sub muted"><code dir="ltr">${o.token.slice(0, 10)}</code> · ${o.currency}</div>
                  </td>
                  <td>
                    ${o.customer_name}
                    <div class="table-sub muted" dir="ltr">${o.customer_email}</div>
                  </td>
                  <td class="nowrap" dir="ltr">${o.amount} ${o.currency}</td>
                  <td>
                    ${orderBadge(o.status, t)}
                    ${o.tx_hash ? html`<div class="table-sub muted" dir="ltr" title="${o.tx_hash}">${truncate(o.tx_hash, 16)}</div>` : ''}
                  </td>
                  <td class="muted nowrap">${formatDate(o.created_at, true, lang)}</td>
                  <td class="cell-actions">
                    <a class="btn btn-sm btn-ghost" href="${buildPath(`/order/${o.token}`)}" target="_blank" rel="noopener">${t('admin.viewOrder')}</a>
                    ${o.status === 'paid'
                      ? html`<button class="btn btn-sm btn-outline" type="button" data-order-toggle data-id="${o.id}" data-status="pending">${t('admin.markPending')}</button>`
                      : html`<button class="btn btn-sm btn-primary" type="button" data-order-toggle data-id="${o.id}" data-status="paid" data-tx="${o.tx_hash}">${t('admin.markPaid')}</button>`}
                  </td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`
    : emptyState(
        t('admin.ordersEmptyTitle'),
        t('admin.ordersEmptyHint'),
        status ? raw('') : html`<a class="btn btn-primary" href="${buildPath('/admin/products')}">${t('admin.products')}</a>`,
      );

  const body = html`
    <div class="list-toolbar">
      <nav class="tabs" aria-label="${t('admin.statusFilter')}">
        ${tabs.map((tab) => html`<a class="tab ${tab.value === status ? 'active' : ''}" href="${buildPath('/admin/orders', { status: tab.value })}">${tab.label}</a>`)}
      </nav>
    </div>
    <section class="card">
      ${table}
      ${paginationHtml(page, totalPages, (p) => buildPath('/admin/orders', { status, page: p > 1 ? p : undefined }), t, lang)}
    </section>`;

  setHtml(root, adminLayout(ctx, 'orders', t('admin.orders'), body));
  bindAdminChrome(root, ctx);

  root.querySelectorAll<HTMLButtonElement>('[data-order-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const next = btn.dataset.status === 'paid' ? 'paid' : 'pending';
      if (!id || btn.disabled) return;
      let txHash: string | undefined;
      if (next === 'paid') {
        const input = window.prompt(t('admin.txHashPrompt'), btn.dataset.tx ?? '');
        if (input === null) return;
        txHash = input.trim();
      }
      btn.disabled = true;
      try {
        await ctx.cms.updateOrder(id, txHash === undefined ? { status: next } : { status: next, tx_hash: txHash });
        toast(t('admin.orderUpdated'));
        ctx.rerender();
      } catch (err) {
        btn.disabled = false;
        toast(err instanceof Error ? err.message : t('common.errorUnknown'), 'error');
      }
    });
  });
}
