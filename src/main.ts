import './styles.css';
import { DEFAULT_SETTINGS, type AppContext } from './context.ts';
import type { AccessInfo, Settings } from './types.ts';
import { ApiClient, ApiError } from './lib/api.ts';
import { clearSession, loadSession, saveSession } from './lib/auth.ts';
import { Cms } from './lib/cms.ts';
import { loadConfig } from './lib/config.ts';
import { html, setHtml } from './lib/html.ts';
import { applyDocumentLang, domLang, langOf, translator } from './lib/i18n.ts';
import { browserUrl, buildPath, loginRedirectTarget, parseHash, parsePath } from './lib/router.ts';
import { applySeo } from './lib/seo.ts';
import { adminLayout, bindAdminChrome, renderDashboard } from './views/admin.ts';
import { renderCategoryEditor, renderCategoryList, renderMediaList, renderSettings } from './views/admin-misc.ts';
import { renderPageEditor, renderPageList, renderPostEditor, renderPostList } from './views/admin-posts.ts';
import {
  renderAddressEditor,
  renderAddressList,
  renderOrderList,
  renderProductEditor,
  renderProductList,
} from './views/admin-shop.ts';
import { renderLogin } from './views/login.ts';
import {
  renderCategory,
  renderHome,
  renderNotFound,
  renderOrder,
  renderPost,
  renderProduct,
  renderLocked,
  renderStaticPage,
  renderStore,
  renderTag,
} from './views/site.ts';

const root = document.getElementById('app') as HTMLElement;

function loading(): void {
  // Keep pre-rendered HTML visible until the fresh view is ready (avoids flash and layout shift).
  if (root.childElementCount > 0) return;
  setHtml(
    root,
    html`<div class="page-loading" role="status" aria-label="${translator(domLang())('common.loading')}"><span class="spinner"></span></div>`,
  );
}

function renderFatal(err: unknown): void {
  const t = translator(domLang());
  const message = err instanceof Error && err.message ? err.message : t('common.errorUnknown');
  setHtml(
    root,
    html`<div class="fatal">
      <div class="card fatal-card">
        <h1>${t('common.errorTitle')}</h1>
        <p class="muted">${message}</p>
        <div class="fatal-actions">
          <button class="btn btn-primary" type="button" id="retry-btn">${t('common.retry')}</button>
          <a class="btn btn-ghost" href="${buildPath('/')}">${t('common.home')}</a>
        </div>
      </div>
    </div>`,
  );
  root.querySelector('#retry-btn')?.addEventListener('click', () => window.location.reload());
}

function renderAdminNotFound(ctx: AppContext): void {
  const t = translator(langOf(ctx.settings));
  setHtml(
    root,
    adminLayout(
      ctx,
      'dashboard',
      t('admin.notFound'),
      html`<div class="card empty-state">
        <p class="empty-title">${t('admin.notFoundText')}</p>
        <a class="btn btn-primary" href="${buildPath('/admin')}">${t('admin.backToDashboard')}</a>
      </div>`,
    ),
  );
  bindAdminChrome(root, ctx);
}

function appPathOf(url: URL): string {
  const route = parsePath(url.pathname, url.search);
  const query = route.query.toString();
  return route.path + (query ? `?${query}` : '');
}

function currentAppPath(): string {
  return appPathOf(new URL(location.href));
}

/** Old shared links (`#/post/slug`) are rewritten once to their clean History API URL. */
function migrateLegacyHash(): void {
  const hash = location.hash;
  if (!hash.startsWith('#/')) return;
  const route = parseHash(hash);
  const query = route.query.toString();
  history.replaceState(null, '', browserUrl(route.path + (query ? `?${query}` : '')));
}

const FILE_EXTENSION = /\.(?:xml|txt|json|png|jpe?g|webp|gif|svg|ico|css|js|mjs|pdf|zip|woff2?)$/i;

async function boot(): Promise<void> {
  migrateLegacyHash();
  loading();
  const config = await loadConfig();
  const api = new ApiClient(config.apiUrl);
  const cms = new Cms(api);

  let session = loadSession();
  if (session) {
    api.setToken(session.token);
    try {
      const user = await cms.me();
      session = { ...session, user };
      saveSession(session);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        session = null;
        api.setToken(null);
        clearSession();
      } else if (err instanceof ApiError && err.status === 0) {
        throw err;
      }
      // Any other failure: keep the stored session and let the views surface errors.
    }
  }

  let settings: Settings = DEFAULT_SETTINGS;
  try {
    settings = await cms.getSettings();
  } catch (err) {
    if (err instanceof ApiError && err.status === 0) throw err;
  }

  let access: AccessInfo;
  try {
    access = await cms.getAccess();
  } catch (err) {
    if (err instanceof ApiError && err.status === 0) throw err;
    access = {
      allowed: !settings.private_mode && settings.allow_search_engines !== false,
      private_mode: Boolean(settings.private_mode),
      allow_search_engines: settings.allow_search_engines !== false,
      client_ip: '',
    };
  }

  applyDocumentLang(langOf(settings));
  api.setLang(langOf(settings));
  const ctx: AppContext = {
    cms,
    session,
    settings,
    navigate(path) {
      const target = browserUrl(path);
      if (location.pathname + location.search === target) {
        void render();
      } else {
        history.pushState(null, '', target);
        void render(true);
      }
    },
    rerender() {
      void render();
    },
    setSession(next) {
      ctx.session = next;
    },
    setSettings(next) {
      ctx.settings = next;
      applyDocumentLang(langOf(next));
      api.setLang(langOf(next));
    },
    setTitle(title) {
      document.title = title ? `${title} | ${ctx.settings.site_title}` : ctx.settings.site_title;
    },
    setSeo(meta) {
      applySeo(meta, ctx.settings, ctx.siteUrl);
    },
  };

  async function render(scrollTop = false): Promise<void> {
    const route = parsePath(location.pathname, location.search);
    const seg = route.segments;
    loading();
    try {
      if (seg[0] === 'admin') {
        if (!ctx.session) {
          renderLogin(root, ctx, loginRedirectTarget(route) ?? '/admin');
          return;
        }
        if (seg.length === 1) return await renderDashboard(root, ctx);
        if (seg[1] === 'posts') {
          if (seg.length === 2) return await renderPostList(root, ctx, route);
          if (seg.length === 3 && seg[2] === 'new') return await renderPostEditor(root, ctx);
          if (seg.length === 3) return await renderPostEditor(root, ctx, seg[2]);
        }
        if (seg[1] === 'pages') {
          if (seg.length === 2) return await renderPageList(root, ctx, route);
          if (seg.length === 3 && seg[2] === 'new') return await renderPageEditor(root, ctx);
          if (seg.length === 3) return await renderPageEditor(root, ctx, seg[2]);
        }
        if (seg[1] === 'categories') {
          if (seg.length === 2) return await renderCategoryList(root, ctx, route);
          if (seg.length === 3 && seg[2] === 'new') return await renderCategoryEditor(root, ctx);
          if (seg.length === 3) return await renderCategoryEditor(root, ctx, seg[2]);
        }
        if (seg[1] === 'products') {
          if (seg.length === 2) return await renderProductList(root, ctx, route);
          if (seg.length === 3 && seg[2] === 'new') return await renderProductEditor(root, ctx);
          if (seg.length === 3) return await renderProductEditor(root, ctx, seg[2]);
        }
        if (seg[1] === 'addresses') {
          if (seg.length === 2) return await renderAddressList(root, ctx);
          if (seg.length === 3 && seg[2] === 'new') return await renderAddressEditor(root, ctx);
          if (seg.length === 3) return await renderAddressEditor(root, ctx, seg[2]);
        }
        if (seg[1] === 'orders' && seg.length === 2) return await renderOrderList(root, ctx, route);
        if (seg[1] === 'media' && seg.length === 2) return await renderMediaList(root, ctx);
        if (seg[1] === 'settings' && seg.length === 2) return await renderSettings(root, ctx);
        renderAdminNotFound(ctx);
        return;
      }

      if (!access.allowed) {
        // The token may have been obtained after boot (e.g. signing in from a not-yet-allowed IP).
        try {
          access = await cms.getAccess();
        } catch {
          // keep the previous gate decision
        }
      }
      if (!access.allowed) {
        renderLocked(root, ctx, access.client_ip);
        return;
      }
      if (seg.length === 0) return await renderHome(root, ctx, route);
      if (seg[0] === 'post' && seg.length === 2) return await renderPost(root, ctx, route);
      if (seg[0] === 'page' && seg.length === 2) return await renderStaticPage(root, ctx, route);
      if (seg[0] === 'category' && seg.length === 2) return await renderCategory(root, ctx, route);
      if (seg[0] === 'tag' && seg.length === 2) return await renderTag(root, ctx, route);
      if (seg[0] === 'store' && seg.length === 1) return await renderStore(root, ctx);
      if (seg[0] === 'product' && seg.length === 2) return await renderProduct(root, ctx, route);
      if (seg[0] === 'order' && seg.length === 2) return await renderOrder(root, ctx, route);
      await renderNotFound(root, ctx);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        // Token expired or revoked while using the admin panel.
        api.setToken(null);
        clearSession();
        ctx.setSession(null);
        renderLogin(root, ctx, '/admin');
        return;
      }
      renderFatal(err);
    } finally {
      if (scrollTop) window.scrollTo(0, 0);
    }
  }

  // Client-side navigation for internal links (external, new-tab, download and file links stay native).
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as Element | null)?.closest?.('a[href]');
    if (!(anchor instanceof HTMLAnchorElement)) return;
    if (anchor.target && anchor.target !== '_self') return;
    if (anchor.hasAttribute('download')) return;
    const attr = anchor.getAttribute('href') ?? '';
    if (!attr || attr.startsWith('#')) return;

    const url = new URL(anchor.href, location.href);
    if (url.origin !== location.origin) return;
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
    if (FILE_EXTENSION.test(url.pathname)) return;
    const prefix = buildPath('/').replace(/\/$/, '');
    if (prefix && url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`)) return;

    event.preventDefault();
    const nextPath = appPathOf(url);
    if (nextPath === currentAppPath()) {
      void render();
    } else {
      history.pushState(null, '', url.pathname + url.search);
      void render(true);
    }
  });

  window.addEventListener('popstate', () => {
    void render();
  });
  window.addEventListener('hashchange', () => {
    if (!location.hash.startsWith('#/')) return;
    migrateLegacyHash();
    void render(true);
  });
  window.addEventListener('pageshow', (event) => {
    // Re-read the session when the tab is restored from bfcache (e.g. after logging out elsewhere).
    if (event.persisted) window.location.reload();
  });

  await render();
}

boot().catch((err) => renderFatal(err));
