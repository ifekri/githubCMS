export type Currency = 'BTC' | 'TRX' | 'ETH';
export const CURRENCIES = ['BTC', 'TRX', 'ETH'] as const;

const ADDRESS_PATTERNS: Record<Currency, RegExp> = {
  BTC: /^(?:[13][1-9A-HJ-NP-Za-km-z]{25,34}|bc1[a-z0-9]{11,71})$/i,
  TRX: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
  ETH: /^0x[0-9a-fA-F]{40}$/,
};

/** Rejects malformed wallet addresses before they can be saved or shown to customers. */
export function isValidAddress(currency: string, address: string): boolean {
  const pattern = ADDRESS_PATTERNS[currency as Currency];
  return Boolean(pattern && pattern.test(address));
}

const AMOUNT_RE = /^(?:0|[1-9]\d{0,17})(?:\.\d{1,12})?$/;

/** Positive decimal amount with up to 12 fractional digits; stored as text to avoid float loss. */
export function isValidAmount(value: string): boolean {
  return AMOUNT_RE.test(value) && Number(value) > 0;
}

/** Attachment header with an ASCII fallback plus RFC 5987 UTF-8 filename. */
export function contentDisposition(filename: string): string {
  const name = filename || 'download';
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
