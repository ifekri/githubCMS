// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/context.ts';
import { formatDate, formatNumber, readingTime } from '../src/lib/format.ts';
import { LOCALES, applyDocumentLang, langOf, localeOf, translator } from '../src/lib/i18n.ts';
import { renderSeoHead } from '../src/lib/seo.ts';

describe('i18n helpers', () => {
  it('defaults to English and accepts only en/fa', () => {
    expect(langOf(null)).toBe('en');
    expect(langOf({})).toBe('en');
    expect(langOf({ language: 'fa' })).toBe('fa');
    expect(langOf({ language: 'de' })).toBe('en');
    expect(LOCALES.en).toMatchObject({ dir: 'ltr', htmlLang: 'en' });
    expect(LOCALES.fa).toMatchObject({ dir: 'rtl', htmlLang: 'fa-IR' });
    expect(localeOf('fa').ogLocale).toBe('fa_IR');
  });

  it('translates keys and interpolates variables in both languages', () => {
    expect(translator('en')('site.pageTitle', { page: 2, site: 'My Site' })).toBe('Page 2 | My Site');
    expect(translator('fa')('site.pageTitle', { page: 2, site: 'سایت' })).toBe('صفحه 2 | سایت');
    expect(translator('en')('admin.language')).toBe('Site language');
    expect(translator('fa')('admin.language')).toBe('زبان سایت');
  });

  it('formats numbers, dates and reading time per language', () => {
    expect(formatNumber(1234, 'en')).toBe('1,234');
    expect(formatNumber(1234, 'fa')).toMatch(/۱/);
    expect(formatDate('2026-01-01T10:00:00Z')).toBe('January 1, 2026');
    expect(formatDate('2026-01-01T10:00:00Z', false, 'fa')).toMatch(/۱۴۰۴/);
    expect(readingTime('one two three')).toBe('1 min read');
    expect(readingTime('یک دو سه', 'fa')).toBe('۱ دقیقه مطالعه');
  });

  it('sets document language and direction from the selected language', () => {
    applyDocumentLang('fa');
    expect(document.documentElement.lang).toBe('fa-IR');
    expect(document.documentElement.dir).toBe('rtl');
    applyDocumentLang('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('renders locale-aware Open Graph metadata from settings', () => {
    const base = { ...DEFAULT_SETTINGS, language: 'en' as const };
    const en = renderSeoHead({ title: 'Hello', path: '/' }, base, 'https://example.com');
    const fa = renderSeoHead({ title: 'سلام', path: '/' }, { ...base, language: 'fa' }, 'https://example.com');
    expect(en).toContain('property="og:locale" content="en_US"');
    expect(fa).toContain('property="og:locale" content="fa_IR"');
  });
});
