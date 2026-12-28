import { describe, expect, it } from 'vitest';
import { slugify } from '../src/lib/slug.ts';
import { formatDate, parseTags, readingTime, stripMarkdown, truncate } from '../src/lib/format.ts';

describe('slugify', () => {
  it('handles Persian text and punctuation', () => {
    expect(slugify('سلام دنیا!')).toBe('سلام-دنیا');
    expect(slugify('مقاله ۱۴۰۴')).toBe('مقاله-۱۴۰۴');
  });

  it('lowercases Latin and collapses separators', () => {
    expect(slugify('  Hello, World! 2024  ')).toBe('hello-world-2024');
    expect(slugify('a__b   c')).toBe('a-b-c');
    expect(slugify('---')).toBe('');
  });

  it('normalizes Arabic yeh/kaf and strips diacritics', () => {
    expect(slugify('علي كريم')).toBe('علی-کریم');
    expect(slugify('مُحَمَّد')).toBe('محمد');
  });

  it('drops symbols that are not letters or digits', () => {
    expect(slugify('C++ & TypeScript')).toBe('c-typescript');
  });
});

describe('format helpers', () => {
  it('parses tags separated by Latin or Persian commas and dedupes', () => {
    expect(parseTags('a، b, a , c')).toEqual(['a', 'b', 'c']);
    expect(parseTags(' , ، ')).toEqual([]);
  });

  it('truncates long text with an ellipsis', () => {
    expect(truncate('abcdefghij', 5)).toBe('abcd…');
    expect(truncate('short', 50)).toBe('short');
  });

  it('strips markdown syntax', () => {
    expect(stripMarkdown('# عنوان\n\nمتن **پررنگ** و [لینک](https://a.com)\n\n```\ncode\n```')).toBe('عنوان متن پررنگ و لینک');
  });

  it('formats dates in English by default and Persian calendar for Persian', () => {
    expect(formatDate('2026-01-01T10:00:00Z')).toBe('January 1, 2026');
    expect(formatDate('2026-01-01T10:00:00Z', false, 'fa')).toMatch(/۱۴۰۴/);
    expect(formatDate(null)).toBe('—');
    expect(formatDate('not-a-date')).toBe('—');
  });

  it('computes reading time in the selected language', () => {
    expect(readingTime('one two three')).toBe('1 min read');
    expect(readingTime('یک دو سه', 'fa')).toBe('۱ دقیقه مطالعه');
  });
});
