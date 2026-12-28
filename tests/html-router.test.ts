import { describe, expect, it } from 'vitest';
import { escapeHtml, html, raw, SafeHtml, setHtml } from '../src/lib/html.ts';
import { buildPath, browserUrl, loginRedirectTarget, parseHash, parsePath, routeWithQuery } from '../src/lib/router.ts';
import { loadConfig } from '../src/lib/config.ts';
import { absoluteUrl, renderSeoHead, resolveSiteUrl } from '../src/lib/seo.ts';
import { DEFAULT_SETTINGS } from '../src/context.ts';

describe('html template', () => {
  it('escapes interpolated values', () => {
    const out = html`<p title="${'a"b'}">${'<b>x</b>'}</p>`.value;
    expect(out).toBe('<p title="a&quot;b">&lt;b&gt;x&lt;/b&gt;</p>');
  });

  it('trusts raw() and nested templates, skips nullish and booleans', () => {
    const inner = html`<em>${'a&b'}</em>`;
    const out = html`<div>${raw('<hr>')}${inner}${null}${undefined}${false}${[html`<i>1</i>`, html`<i>2</i>`]}</div>`.value;
    expect(out).toBe('<div><hr><em>a&amp;b</em><i>1</i><i>2</i></div>');
  });

  it('escapes all five HTML-sensitive characters', () => {
    expect(escapeHtml(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  });

  it('setHtml accepts SafeHtml and plain strings', () => {
    const el = { innerHTML: '' } as unknown as Element;
    setHtml(el, html`<b>${'x'}</b>`);
    expect(el.innerHTML).toBe('<b>x</b>');
    setHtml(el, 'plain');
    expect(el.innerHTML).toBe('plain');
    expect(raw('a') instanceof SafeHtml).toBe(true);
  });
});

describe('history router with legacy hash support', () => {
  it('parses path, decoded segments and query', () => {
    const r = parseHash('#/post/%D8%B3%D9%84%D8%A7%D9%85?x=1&y=two');
    expect(r.path).toBe('/post/%D8%B3%D9%84%D8%A7%D9%85');
    expect(r.segments).toEqual(['post', 'سلام']);
    expect(r.query.get('x')).toBe('1');
    expect(r.query.get('y')).toBe('two');
  });

  it('handles empty hashes and missing leading slash', () => {
    expect(parseHash('').segments).toEqual([]);
    expect(parseHash('').path).toBe('/');
    expect(parseHash('#admin/posts').segments).toEqual(['admin', 'posts']);
  });

  it('strips the deployment base path and parses query strings', () => {
    const r = parsePath('/githubCMS/post/%D8%B3%D9%84%D8%A7%D9%85/', '?page=2', '/githubCMS');
    expect(r.path).toBe('/post/%D8%B3%D9%84%D8%A7%D9%85/');
    expect(r.segments).toEqual(['post', 'سلام']);
    expect(r.query.get('page')).toBe('2');
    expect(parsePath('/githubCMS', '', '/githubCMS').segments).toEqual([]);
    expect(parsePath('/githubCMS/admin', '', '/githubCMS/').segments).toEqual(['admin']);
  });

  it('builds app paths with query and omits empty values', () => {
    expect(buildPath('/admin/posts', { status: 'draft', q: undefined, page: 2, x: '' })).toBe('/admin/posts?status=draft&page=2');
    expect(buildPath('/')).toBe('/');
    expect(routeWithQuery('/', { q: 'سلام', page: undefined })).toBe('/?q=%D8%B3%D9%84%D8%A7%D9%85');
    expect(browserUrl('/post/x')).toBe('/post/x');
  });

  it('computes the post-login redirect target', () => {
    expect(loginRedirectTarget(parseHash('#/admin/posts?status=draft'))).toBe('/admin/posts?status=draft');
    expect(loginRedirectTarget(parseHash('#/admin'))).toBe('/admin');
    expect(loginRedirectTarget(parseHash('#/post/x'))).toBeNull();
    expect(loginRedirectTarget(parsePath('/admin/posts', '?status=draft'))).toBe('/admin/posts?status=draft');
  });
});

describe('SEO head rendering', () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    site_title: 'وب‌نامه',
    site_url: 'https://example.com/blog',
    keywords: 'فناوری',
    og_image: '/og.jpg',
  };

  it('resolves site URL from settings first, then fallback', () => {
    expect(resolveSiteUrl(settings, 'https://fallback.test')).toBe('https://example.com/blog');
    expect(resolveSiteUrl({ ...settings, site_url: '' }, 'https://fallback.test/')).toBe('https://fallback.test');
    expect(absoluteUrl('/post/x', 'https://example.com/blog')).toBe('https://example.com/blog/post/x');
    expect(absoluteUrl('https://cdn.test/a.jpg', 'https://example.com')).toBe('https://cdn.test/a.jpg');
  });

  it('renders canonical, Open Graph, Twitter, RSS and JSON-LD with escaping', () => {
    const head = renderSeoHead(
      {
        title: 'عنوان <تست> | وب‌نامه',
        description: 'توضیح',
        path: '/post/x',
        type: 'article',
        image: '/cover.jpg',
        tags: ['وب'],
        jsonLd: { '@type': 'BlogPosting', headline: '<script>' },
      },
      settings,
      'https://example.com/blog',
    );
    expect(head).toContain('<title data-seo>عنوان &lt;تست&gt; | وب‌نامه</title>');
    expect(head).toContain('rel="canonical" href="https://example.com/blog/post/x"');
    expect(head).toContain('property="og:image" content="https://example.com/blog/cover.jpg"');
    expect(head).toContain('content="summary_large_image"');
    expect(head).toContain('property="og:locale" content="en_US"');
    expect(head).toContain('rel="alternate" type="application/rss+xml"');
    expect(head).toContain('https://example.com/blog/rss.xml');
    expect(head).toContain('\\u003cscript>');
    expect(head).not.toContain('<script>');
    expect(head).toContain('name="keywords" content="وب, فناوری"');
  });

  it('uses Persian locale metadata when the site language is Persian', () => {
    const faSettings = { ...settings, language: 'fa' as const };
    const head = renderSeoHead({ title: 'نوشته', path: '/post/x' }, faSettings, 'https://example.com/blog');
    expect(head).toContain('property="og:locale" content="fa_IR"');
  });

  it('marks noindex pages without canonical or RSS', () => {
    const head = renderSeoHead({ title: 'یافت نشد', noindex: true, path: '/x' }, settings, 'https://example.com/blog');
    expect(head).toContain('content="noindex, nofollow"');
    expect(head).not.toContain('rel="canonical"');
    expect(head).not.toContain('application/rss+xml');
  });
});

describe('runtime config', () => {
  it('reads apiUrl from token.json and trims trailing slash', async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({ apiUrl: 'https://api.example.com///' }), { status: 200 })) as typeof fetch;
    expect(await loadConfig(fakeFetch, '/repo/')).toEqual({ apiUrl: 'https://api.example.com' });
  });

  it('throws a helpful error when no apiUrl is configured', async () => {
    const failingFetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    await expect(loadConfig(failingFetch, '/')).rejects.toThrow(/token\.json/);
  });
});
