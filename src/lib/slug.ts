/**
 * Unicode-aware slugify: keeps Persian/Arabic letters and digits, normalizes Arabic yeh/kaf,
 * strips diacritics/tatweel, lowercases Latin, collapses everything else to single dashes.
 */
export function slugify(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064A\u0649]/g, '\u06CC') // ي ى -> ی
    .replace(/\u0643/g, '\u06A9') // ك -> ک
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // diacritics + tatweel
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}
