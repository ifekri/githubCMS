import type { AppContext } from '../context.ts';
import { clearSession } from '../lib/auth.ts';
import { formatDate } from '../lib/format.ts';
import { html, raw, setHtml, type SafeHtml } from '../lib/html.ts';
import { buildPath } from '../lib/router.ts';
import { toast } from '../lib/toast.ts';
import { emptyState, faNum, statusBadge } from './components.ts';

export type AdminSection = 'dashboard' | 'posts' | 'pages' | 'categories' | 'media' | 'settings';

export function adminLayout(
  ctx: AppContext,
  active: AdminSection,
  title: string,
  body: SafeHtml,
  actions: SafeHtml = raw(''),
): SafeHtml {
  const s = ctx.settings;
  const user = ctx.session?.user;
  ctx.setSeo({ title: `${title} | ${s.site_title}`, noindex: true });
  const nav: Array<{ key: AdminSection; href: string; label: string }> = [
    { key: 'dashboard', href: buildPath('/admin'), label: 'داشبورد' },
    { key: 'posts', href: buildPath('/admin/posts'), label: 'نوشته‌ها' },
    { key: 'pages', href: buildPath('/admin/pages'), label: 'برگه‌ها' },
    { key: 'categories', href: buildPath('/admin/categories'), label: 'دسته‌بندی‌ها' },
    { key: 'media', href: buildPath('/admin/media'), label: 'رسانه‌ها' },
    { key: 'settings', href: buildPath('/admin/settings'), label: 'تنظیمات' },
  ];
  return html`<div class="admin">
    <aside class="sidebar">
      <a class="brand sidebar-brand" href="${buildPath('/admin')}">
        <span class="brand-mark">${s.site_title.slice(0, 1)}</span>
        <span class="brand-col"><span class="brand-text">${s.site_title}</span><small>پنل مدیریت</small></span>
      </a>
      <nav class="sidebar-nav" aria-label="منوی مدیریت">
        ${nav.map(
          (n) =>
            html`<a class="nav-item ${n.key === active ? 'active' : ''}" href="${n.href}"${n.key === active ? raw(' aria-current="page"') : ''}>${n.label}<span class="nav-dot" aria-hidden="true"></span></a>`,
        )}
      </nav>
      <div class="sidebar-footer">
        <div class="user-chip">
          <span class="avatar" aria-hidden="true">${(user?.name || user?.email || '?').slice(0, 1)}</span>
          <span class="user-meta"><strong>${user?.name || 'کاربر'}</strong><small dir="ltr">${user?.email ?? ''}</small></span>
        </div>
        <div class="sidebar-actions">
          <a class="btn btn-sm btn-outline" href="${buildPath('/')}" target="_blank" rel="noopener">مشاهده سایت</a>
          <button class="btn btn-sm btn-danger-ghost" type="button" data-action="logout">خروج</button>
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
  root.querySelectorAll<HTMLButtonElement>('[data-action="logout"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      await ctx.cms.logout();
      ctx.cms.api.setToken(null);
      clearSession();
      ctx.setSession(null);
      toast('از حساب کاربری خارج شدید', 'info');
      ctx.navigate('/');
    });
  });
}

export async function renderDashboard(root: HTMLElement, ctx: AppContext): Promise<void> {
  const [published, drafts, pages, publishedPages, categories, recent] = await Promise.all([
    ctx.cms.listPosts({ status: 'published', limit: 1 }),
    ctx.cms.listPosts({ status: 'draft', limit: 1 }),
    ctx.cms.listPages({ limit: 1 }),
    ctx.cms.listPages({ status: 'published', limit: 1 }),
    ctx.cms.listCategories({ limit: 1 }),
    ctx.cms.listPosts({ limit: 5 }),
  ]);

  const stats = [
    { label: 'نوشته‌های منتشرشده', value: published.total, href: buildPath('/admin/posts', { status: 'published' }) },
    { label: 'پیش‌نویس‌ها', value: drafts.total, href: buildPath('/admin/posts', { status: 'draft' }) },
    { label: 'برگه‌ها', value: pages.total, sub: `${faNum(publishedPages.total)} منتشرشده`, href: buildPath('/admin/pages') },
    { label: 'دسته‌بندی‌ها', value: categories.total, href: buildPath('/admin/categories') },
  ];

  const recentTable = recent.items.length
    ? html`<div class="table-wrap">
        <table class="table">
          <thead><tr><th>عنوان</th><th>وضعیت</th><th>تاریخ</th><th></th></tr></thead>
          <tbody>
            ${recent.items.map(
              (p) =>
                html`<tr>
                  <td><a class="table-title" href="${buildPath(`/admin/posts/${p.id}`)}">${p.title}</a></td>
                  <td>${statusBadge(p.status)}</td>
                  <td class="muted nowrap">${formatDate(p.updated_at)}</td>
                  <td class="cell-actions"><a class="btn btn-sm btn-outline" href="${buildPath(`/admin/posts/${p.id}`)}">ویرایش</a></td>
                </tr>`,
            )}
          </tbody>
        </table>
      </div>`
    : emptyState('هنوز نوشته‌ای ندارید', 'اولین نوشته خود را بنویسید و منتشر کنید.', html`<a class="btn btn-primary" href="${buildPath('/admin/posts/new')}">نوشته جدید</a>`);

  const body = html`
    <div class="stat-grid">
      ${stats.map(
        (st) =>
          html`<a class="stat-card card" href="${st.href}">
            <span class="stat-label">${st.label}</span>
            <strong class="stat-value">${faNum(st.value)}</strong>
            ${st.sub ? html`<small class="muted">${st.sub}</small>` : ''}
          </a>`,
      )}
    </div>
    <section class="card">
      <div class="card-head">
        <h2>آخرین نوشته‌ها</h2>
        <a class="btn btn-sm btn-primary" href="${buildPath('/admin/posts/new')}">نوشته جدید</a>
      </div>
      ${recentTable}
    </section>
    <section class="card">
      <h2>دسترسی سریع</h2>
      <div class="quick-links">
        <a class="btn btn-outline" href="${buildPath('/admin/pages/new')}">برگه جدید</a>
        <a class="btn btn-outline" href="${buildPath('/admin/categories')}">مدیریت دسته‌بندی‌ها</a>
        <a class="btn btn-outline" href="${buildPath('/admin/media')}">کتابخانه رسانه</a>
        <a class="btn btn-outline" href="${buildPath('/admin/settings')}">تنظیمات سایت</a>
        <a class="btn btn-outline" href="${buildPath('/')}" target="_blank" rel="noopener">مشاهده سایت</a>
      </div>
    </section>`;

  setHtml(root, adminLayout(ctx, 'dashboard', 'داشبورد', body));
  bindAdminChrome(root, ctx);
}
