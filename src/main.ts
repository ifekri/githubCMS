import './styles.css';
import { DEFAULT_SETTINGS, type AppContext } from './context.ts';
import { ApiClient, ApiError } from './lib/api.ts';
import { clearSession, loadSession, saveSession } from './lib/auth.ts';
import { Cms } from './lib/cms.ts';
import { loadConfig } from './lib/config.ts';
import { html, setHtml } from './lib/html.ts';
import { loginRedirectTarget, parseHash } from './lib/router.ts';
import type { Settings } from './types.ts';
import { adminLayout, bindAdminChrome, renderDashboard } from './views/admin.ts';
import { renderCategoryEditor, renderCategoryList, renderSettings } from './views/admin-misc.ts';
import { renderPageEditor, renderPageList, renderPostEditor, renderPostList } from './views/admin-posts.ts';
import { renderLogin } from './views/login.ts';
import { renderCategory, renderHome, renderNotFound, renderPost, renderStaticPage } from './views/site.ts';

const root = document.getElementById('app') as HTMLElement;

function loading(): void {
  setHtml(
    root,
    html`<div class="page-loading" role="status" aria-label="در حال بارگذاری"><span class="spinner"></span></div>`,
  );
}

function renderFatal(err: unknown): void {
  const message = err instanceof Error && err.message ? err.message : 'خطای نامشخص رخ داد';
  setHtml(
    root,
    html`<div class="fatal">
      <div class="card fatal-card">
        <h1>مشکلی پیش آمد</h1>
        <p class="muted">${message}</p>
        <div class="fatal-actions">
          <button class="btn btn-primary" type="button" id="retry-btn">تلاش دوباره</button>
          <a class="btn btn-ghost" href="#/">صفحه اصلی</a>
        </div>
      </div>
    </div>`,
  );
  root.querySelector('#retry-btn')?.addEventListener('click', () => window.location.reload());
}

function renderAdminNotFound(ctx: AppContext): void {
  setHtml(
    root,
    adminLayout(
      ctx,
      'dashboard',
      'یافت نشد',
      html`<div class="card empty-state">
        <p class="empty-title">صفحه مورد نظر در پنل مدیریت یافت نشد.</p>
        <a class="btn btn-primary" href="#/admin">بازگشت به داشبورد</a>
      </div>`,
    ),
  );
  bindAdminChrome(root, ctx);
}

function safeDecode(value: string): string {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

async function boot(): Promise<void> {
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

  const ctx: AppContext = {
    cms,
    session,
    settings,
    navigate(path) {
      const target = `#${path.replace(/^#/, '')}`;
      if (safeDecode(location.hash) === safeDecode(target)) {
        void render();
      } else {
        location.hash = target;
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
    },
    setTitle(title) {
      document.title = title ? `${title} | ${ctx.settings.site_title}` : ctx.settings.site_title;
    },
  };

  async function render(): Promise<void> {
    const route = parseHash(location.hash || '#/');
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
        if (seg[1] === 'settings' && seg.length === 2) return await renderSettings(root, ctx);
        renderAdminNotFound(ctx);
        return;
      }

      if (seg.length === 0) return await renderHome(root, ctx, route);
      if (seg[0] === 'post' && seg.length === 2) return await renderPost(root, ctx, route);
      if (seg[0] === 'page' && seg.length === 2) return await renderStaticPage(root, ctx, route);
      if (seg[0] === 'category' && seg.length === 2) return await renderCategory(root, ctx, route);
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
    }
  }

  window.addEventListener('hashchange', () => {
    void render();
  });
  window.addEventListener('pageshow', (event) => {
    // Re-read the session when the tab is restored from bfcache (e.g. after logging out elsewhere).
    if (event.persisted) window.location.reload();
  });

  await render();
}

boot().catch((err) => renderFatal(err));
