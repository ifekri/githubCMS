import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../src/lib/markdown.ts';

describe('renderMarkdown', () => {
  it('renders headings, paragraphs and inline formatting', () => {
    const out = renderMarkdown('# سلام\n\nمتن **پررنگ** و *مورب* و `کد`.\n\n> نقل قول');
    expect(out).toContain('<h1>سلام</h1>');
    expect(out).toContain('<strong>پررنگ</strong>');
    expect(out).toContain('<em>مورب</em>');
    expect(out).toContain('<code>کد</code>');
    expect(out).toContain('<blockquote><p>نقل قول</p></blockquote>');
  });

  it('renders lists, horizontal rules and fenced code', () => {
    const out = renderMarkdown('- یک\n- دو\n\n1. اول\n2. دوم\n\n---\n\n```js\nconst a = "<b>";\n```');
    expect(out).toContain('<ul><li>یک</li><li>دو</li></ul>');
    expect(out).toContain('<ol><li>اول</li><li>دوم</li></ol>');
    expect(out).toContain('<hr>');
    expect(out).toContain('<pre><code class="lang-js">const a = &quot;&lt;b&gt;&quot;;</code></pre>');
  });

  it('escapes raw HTML instead of passing it through', () => {
    const out = renderMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>');
    expect(out).not.toContain('<script>');
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('renders safe links and images only', () => {
    const out = renderMarkdown('[سایت](https://example.com/?a=1&b=2) ![تصویر](/img/a.png)');
    expect(out).toContain('<a href="https://example.com/?a=1&amp;b=2" rel="noopener noreferrer">سایت</a>');
    expect(out).toContain('<img src="/img/a.png" alt="تصویر" loading="lazy">');
  });

  it('rejects javascript: and protocol-relative URLs', () => {
    const js = renderMarkdown('[بد](javascript:alert(1)) ![بد](javascript:alert(1))');
    expect(js).not.toContain('<a ');
    expect(js).not.toContain('<img');
    expect(renderMarkdown('[بد](//evil.example/x)')).not.toContain('<a ');
  });

  it('cannot be tricked into breaking out of an attribute', () => {
    const out = renderMarkdown('[x](https://a.com/"onmouseover="alert(1))');
    expect(out).not.toMatch(/href="[^"]*"\s+onmouseover=/i);
  });

  it('does not format inside inline code', () => {
    expect(renderMarkdown('`a * b * c`')).toContain('<code>a * b * c</code>');
    expect(renderMarkdown('`<b>`')).toContain('<code>&lt;b&gt;</code>');
  });

  it('turns single newlines inside a paragraph into <br>', () => {
    expect(renderMarkdown('خط اول\nخط دوم')).toContain('<p>خط اول<br>خط دوم</p>');
  });

  it('renders malformed input without hanging or throwing', () => {
    expect(renderMarkdown('```js\nبدون پایان')).toContain('<pre><code');
    expect(() => renderMarkdown('**** ** * _ __ `')).not.toThrow();
  });
});
