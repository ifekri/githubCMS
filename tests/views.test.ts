// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type AppContext } from '../src/context.ts';
import type { Session } from '../src/lib/auth.ts';
import type { Cms } from '../src/lib/cms.ts';
import { parseHash } from '../src/lib/router.ts';
import type { Category, Page, Post, User } from '../src/types.ts';
import { bindAdminChrome } from '../src/views/admin.ts';
import { renderLogin } from '../src/views/login.ts';
import { renderHome } from '../src/views/site.ts';

const user: User = { id: 'u1', email: 'admin@cms.local', name: 'مدیر', role: 'admin' };

function makeCtx(partial: Partial<AppContext> & { cms: Cms }): AppContext {
  return {
    session: null,
    settings: DEFAULT_SETTINGS,
    navigate: vi.fn(),
    rerender: vi.fn(),
    setSession: vi.fn(),
    setSettings: vi.fn(),
    setTitle: vi.fn(),
    setSeo: vi.fn(),
    ...partial,
  };
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('login view', () => {
  it('submits credentials, stores the session and redirects to the requested page', async () => {
    const login = vi.fn(async () => ({ token: 'tok-1', user }));
    const setToken = vi.fn();
    const cms = { login, api: { setToken } } as unknown as Cms;
    const ctx = makeCtx({ cms });
    const root = document.createElement('div');
    document.body.appendChild(root);

    renderLogin(root, ctx, '/admin/posts');
    expect(root.querySelector('h1')?.textContent).toBe('ورود به پنل مدیریت');

    (root.querySelector('#email') as HTMLInputElement).value = 'admin@cms.local';
    (root.querySelector('#password') as HTMLInputElement).value = 'secret-pass';
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(ctx.navigate).toHaveBeenCalledWith('/admin/posts'));
    expect(login).toHaveBeenCalledWith('admin@cms.local', 'secret-pass');
    expect(setToken).toHaveBeenCalledWith('tok-1');
    expect(ctx.setSession).toHaveBeenCalledWith({ token: 'tok-1', user });
    expect(JSON.parse(localStorage.getItem('githubcms.session') ?? '{}')).toMatchObject({ token: 'tok-1' });
  });

  it('shows the API error and does not navigate when credentials are wrong', async () => {
    const { ApiError } = await import('../src/lib/api.ts');
    const login = vi.fn(async () => {
      throw new ApiError(401, 'ایمیل یا رمز عبور نادرست است', 'invalid_credentials');
    });
    const cms = { login, api: { setToken: vi.fn() } } as unknown as Cms;
    const ctx = makeCtx({ cms });
    const root = document.createElement('div');
    document.body.appendChild(root);

    renderLogin(root, ctx, '/admin');
    (root.querySelector('#email') as HTMLInputElement).value = 'a@b.c';
    (root.querySelector('#password') as HTMLInputElement).value = 'wrong';
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(root.querySelector('.form-error')?.textContent).toBe('ایمیل یا رمز عبور نادرست است'));
    expect(ctx.navigate).not.toHaveBeenCalled();
    expect(localStorage.getItem('githubcms.session')).toBeNull();
  });
});

describe('public home view', () => {
  it('renders published posts, escapes untrusted fields and wires the search form', async () => {
    const post: Post = {
      id: 'p1',
      title: '<img src=x onerror=alert(1)>مقاله خوب',
      slug: 'good-post',
      excerpt: 'خلاصه <script>alert(1)</script>',
      content: 'متن',
      category_id: 'c1',
      tags: [],
      status: 'published',
      featured_image: '',
      author_id: 'u1',
      created_at: '2026-01-01T10:00:00.000Z',
      updated_at: '2026-01-01T10:00:00.000Z',
      published_at: '2026-01-01T10:00:00.000Z',
    };
    const category: Category = { id: 'c1', name: 'فناوری', slug: 'tech', description: '', created_at: '', updated_at: '' };
    const page: Page = { id: 'g1', title: 'درباره ما', slug: 'about', content: '', status: 'published', created_at: '', updated_at: '', published_at: '' };

    const listPosts = vi.fn(async () => ({ items: [post], total: 1, limit: 6, offset: 0 }));
    const cms = {
      api: { baseUrl: 'http://localhost:8787' },
      listPosts,
      listCategories: vi.fn(async () => ({ items: [category], total: 1, limit: 100, offset: 0 })),
      listPages: vi.fn(async () => ({ items: [page], total: 1, limit: 50, offset: 0 })),
    } as unknown as Cms;
    const ctx = makeCtx({ cms, settings: { ...DEFAULT_SETTINGS, site_title: 'سایت آزمایشی', tagline: 'شعار' } });
    const root = document.createElement('div');
    document.body.appendChild(root);

    await renderHome(root, ctx, parseHash('#/'));
    const htmlOut = root.innerHTML;
    expect(htmlOut).toContain('سایت آزمایشی');
    expect(htmlOut).toContain('مقاله خوب');
    expect(htmlOut).not.toContain('<img src=x');
    expect(htmlOut).not.toContain('<script>alert(1)</script>');
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('script')).toBeNull();
    expect(htmlOut).toContain('فناوری');
    expect(htmlOut).toContain('/post/good-post');
    expect(htmlOut).toContain('/page/about');
    // The admin panel is reachable only by its direct URL, never linked from the public site.
    expect(root.querySelector('a[href*="/admin"]')).toBeNull();
    expect(listPosts).toHaveBeenCalledWith(expect.objectContaining({ status: 'published', limit: 6, offset: 0, q: '' }));
    expect(ctx.setSeo).toHaveBeenCalledWith(expect.objectContaining({ path: '/', type: 'website' }));

    const searchInput = root.querySelector<HTMLInputElement>('form[data-search] input[name="q"]')!;
    searchInput.value = 'سلام';
    searchInput.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(ctx.navigate).toHaveBeenCalledWith('/?q=%D8%B3%D9%84%D8%A7%D9%85');
  });
});

describe('admin chrome', () => {
  it('logs out: clears the token and session, then navigates home', async () => {
    const logout = vi.fn(async () => undefined);
    const setToken = vi.fn();
    const cms = { logout, api: { setToken } } as unknown as Cms;
    const ctx = makeCtx({ cms, session: { token: 't', user } as Session });
    localStorage.setItem('githubcms.session', JSON.stringify({ token: 't', user }));

    const root = document.createElement('div');
    root.innerHTML = '<button type="button" data-action="logout">خروج</button>';
    bindAdminChrome(root, ctx);
    root.querySelector('button')!.click();

    await vi.waitFor(() => expect(ctx.navigate).toHaveBeenCalledWith('/'));
    expect(logout).toHaveBeenCalled();
    expect(setToken).toHaveBeenCalledWith(null);
    expect(ctx.setSession).toHaveBeenCalledWith(null);
    expect(localStorage.getItem('githubcms.session')).toBeNull();
  });
});
