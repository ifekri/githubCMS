import { describe, expect, it } from 'vitest';
import { escapeHtml, html, raw, SafeHtml, setHtml } from '../src/lib/html.ts';
import { buildHash, loginRedirectTarget, parseHash } from '../src/lib/router.ts';
import { loadConfig } from '../src/lib/config.ts';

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

describe('hash router', () => {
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

  it('builds hashes and omits empty values', () => {
    expect(buildHash('/admin/posts', { status: 'draft', q: undefined, page: 2, x: '' })).toBe('#/admin/posts?status=draft&page=2');
    expect(buildHash('/')).toBe('#/');
  });

  it('computes the post-login redirect target', () => {
    expect(loginRedirectTarget(parseHash('#/admin/posts?status=draft'))).toBe('/admin/posts?status=draft');
    expect(loginRedirectTarget(parseHash('#/admin'))).toBe('/admin');
    expect(loginRedirectTarget(parseHash('#/post/x'))).toBeNull();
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
