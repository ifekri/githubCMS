import type { AppContext } from '../context.ts';
import { clearSession } from '../lib/auth.ts';
import { formatDate, formatNumber } from '../lib/format.ts';
import { html, raw, setHtml, type SafeHtml } from '../lib/html.ts';
import { langOf, translator, type Translator } from '../lib/i18n.ts';
import { buildPath } from '../lib/router.ts';
import { toast } from '../lib/toast.ts';
import { emptyState, statusBadge } from './components.ts';

export type AdminSection = 'dashboard' | 'posts' | 'pages' | 'categories' | 'products' | 'orders' | 'addresses' | 'media' | 'settings';

export function adminLayout(
  ctx: AppContext,
  active: AdminSection,
  title: string,
  body: SafeHtml,
  actions: SafeHtml = raw(''),
): SafeHtml {
  const s = ctx.settings;
  const t = translator(langOf(s));
  const user = ctx.session?.user;
  ctx.setSeo({ title: `${title} | ${s.site_title}`, noindex: true });
  const nav: Array<{ key: AdminSection; href: string; label: string }> = [
    { key: 'dashboard', href: buildPath('/admin'), label: t('admin.dashboard') },
    { key: 'posts', href: buildPath('/admin/posts'), label: t('admin.posts') },
    { key: 'pages', href: buildPath('/admin/pages'), label: t('admin.pages') },
    { key: 'categories', href: buildPath('/admin/categories'), label: t('admin.categories') },
    { key: 'products', href: buildPath('/admin/products'), label: t('admin.products') },
    { key: 'orders', href: buildPath('/admin/orders'), label: t('admin.orders') },
    { key: 'addresses', href: buildPath('/admin/addresses'), label: t('admin.addresses') },
    { key: 'media', href: buildPath('/admin/media'), label: t('admin.media') },
    { key: 'settings', href: buildPath('/admin/settings'), label: t('admin.settings') },
  ];
  return html`<div class="admin">
    <aside class="sidebar">
      <a class="brand sidebar-brand" href="${buildPath('/admin')}">
        <span class="brand-mark" aria-hidden="true">${s.site_title.slice(0, 1)}</span>
        <span class="brand-col"><span class="brand-text">${s.site_title}</span><small>${t('admin.panel')}</small></span>
      </a>
      <nav class="sidebar-nav" aria-label="${t('admin.adminNav')}">
        ${nav.map(
          (n) =>
            html`<a class="nav-item ${n.key === active ? 'active' : ''}" href="${n.href}"${n.key === active ? raw(' aria-current="page"') : ''}><span>${n.label}</span><span class="nav-dot" aria-hidden="true"></span></a>`,
        )}
      </nav>
      <div class="sidebar-footer">
        <div class="user-chip">
          <span class="avatar" aria-hidden="true">${(user?.name || user?.email || '?').slice(0, 1)}</span>
          <span class="user-meta"><strong>${user?.name || t('admin.userFallback')}</strong><small dir="ltr">${user?.email ?? ''}</small></span>
        </div>
        <div class="sidebar-actions">
          <a class="btn btn-sm btn-outline" href="${buildPath('/')}" target="_blank" rel="noopener">${t('admin.viewSite')}</a>
          <button class="btn btn-sm btn-danger-ghost" type="button" data-action="logout">${t('admin.logout')}</button>
        </div>
      </div>
    </aside>
    <div class="admin-main">
      <header class="admin-topbar">
        <h1>${title}</h1>
        <div class="topbar-actions">${actions}</div>
      </header>
      <div class="admin-body">${body}</div>
    </div>
  </div>`;
}

export function bindAdminChrome(root: HTMLElement, ctx: AppContext): void {
  const t = translator(langOf(ctx.settings));
  root.querySelectorAll<HTMLButtonElement>('[data-action="logout"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      await ctx.cms.logout();
      ctx.cms.api.setToken(null);
      clearSession();
      ctx.setSession(null);
      toast(t('admin.loggedOut'), 'info');
      ctx.navigate('/');
    });
  });
}

export async function renderDashboard(root: HTMLElement, ctx: AppContext): Promise<void> {
  const lang = langOf(ctx.settings);
  const t: Translator = translator(lang);
  const [published, drafts, pages, publishedPages, categories, recent] = await Promise.all([
    ctx.cms.listPosts({ status: 'published', limit: 1 }),
    ctx.cms.listPosts({ status: 'draft', limit: 1 }),
    ctx.cms.listPages({ limit: 1 }),
    ctx.cms.listPages({ status: 'published', limit: 1 }),
    ctx.cms.listCategories({ limit: 1 }),
    ctx.cms.listPosts({ limit: 5 }),
  ]);

  const stats = [
    { label: t('admin.dashboardPublished'), value: published.total, href: buildPath('/admin/posts', { status: 'published' }) },
    { label: t('admin.dashboardDrafts'), value: drafts.total, href: buildPath('/admin/posts', { status: 'draft' }) },
    {
      label: t('admin.dashboardPages'),
      value: pages.total,
      sub: t('admin.publishedCount', { count: formatNumber(publishedPages.total, lang) }),
      href: buildPath('/admin/pages'),
    },
    { label: t('admin.dashboardCategories'), value: categories.total, href: buildPath('/admin/categories') },
  ];

  const recentTable = recent.items.length
    ? html`<div class="table-wrap">
        <table class="table">
          <thead><tr><th>${t('admin.title')}</th><th>${t('admin.status')}</th><th>${t('admin.updated')}</th><th><span class="sr-only">${t('admin.actions')}</span></th></tr></thead>
          <tbody>
            ${recent.items.map(
              (p) =>
                html`<tr>
                  <td><a class="table-title" href="${buildPath(`/admin/posts/${p.id}`)}">${p.title}</a></td>
                  <td>${statusBadge(p.status, t)}</td>
                  <td class="muted nowrap">${formatDate(p.updated_at, false, lang)}</td>
                  <td class="cell-actions"><a class="btn btn-sm btn-outline" href="${buildPath(`/admin/posts/${p.id}`)}">${t('admin.edit')}</a></td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`
    : emptyState(
        t('admin.postsEmptyTitle'),
        t('admin.postsEmptyHint'),
        html`<a class="btn btn-primary" href="${buildPath('/admin/posts/new')}">${t('admin.newPost')}</a>`,
      );

  const body = html`
    <div class="stat-grid">
      ${stats.map(
        (st) =>
          html`<a class="stat-card card" href="${st.href}">
            <span class="stat-label">${st.label}</span>
            <strong class="stat-value">${formatNumber(st.value, lang)}</strong>
            ${st.sub ? html`<small class="muted">${st.sub}</small>` : ''}
          </a>`,
      )}
    </div>
    <section class="card">
      <div class="card-head">
        <h2>${t('admin.recentPosts')}</h2>
        <a class="btn btn-sm btn-primary" href="${buildPath('/admin/posts/new')}">${t('admin.newPost')}</a>
      </div>
      ${recentTable}
    </section>
    <section class="card">
      <h2>${t('admin.quickLinks')}</h2>
      <div class="quick-links">
        <a class="btn btn-outline" href="${buildPath('/admin/pages/new')}">${t('admin.newPage')}</a>
        <a class="btn btn-outline" href="${buildPath('/admin/categories')}">${t('admin.manageCategories')}</a>
        <a class="btn btn-outline" href="${buildPath('/admin/media')}">${t('admin.mediaLibrary')}</a>
        <a class="btn btn-outline" href="${buildPath('/admin/settings')}">${t('admin.siteSettings')}</a>
        <a class="btn btn-outline" href="${buildPath('/')}" target="_blank" rel="noopener">${t('admin.viewSite')}</a>
      </div>
    </section>`;

  setHtml(root, adminLayout(ctx, 'dashboard', t('admin.dashboard'), body));
  bindAdminChrome(root, ctx);
}
