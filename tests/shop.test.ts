import { describe, expect, it } from 'vitest';
import { contentDisposition, isValidAddress, isValidAmount } from '../server/src/shop.ts';

describe('shop helpers', () => {
  it('validates wallet addresses per currency', () => {
    expect(isValidAddress('BTC', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq')).toBe(true);
    expect(isValidAddress('BTC', '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2')).toBe(true);
    expect(isValidAddress('BTC', '0x52908400098527886E0F7030069857D2E4169EE7')).toBe(false);
    expect(isValidAddress('TRX', 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE')).toBe(true);
    expect(isValidAddress('TRX', 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLS')).toBe(false);
    expect(isValidAddress('ETH', '0x52908400098527886E0F7030069857D2E4169EE7')).toBe(true);
    expect(isValidAddress('ETH', '52908400098527886E0F7030069857D2E4169EE7')).toBe(false);
    expect(isValidAddress('DOGE', 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L')).toBe(false);
  });

  it('accepts positive decimal amounts without float loss', () => {
    expect(isValidAmount('0.005')).toBe(true);
    expect(isValidAmount('1200')).toBe(true);
    expect(isValidAmount('0.000000000001')).toBe(true);
    expect(isValidAmount('0')).toBe(false);
    expect(isValidAmount('0.0000000000001')).toBe(false);
    expect(isValidAmount('01')).toBe(false);
    expect(isValidAmount('1e-5')).toBe(false);
    expect(isValidAmount('-1')).toBe(false);
    expect(isValidAmount('abc')).toBe(false);
  });

  it('builds a safe attachment header with UTF-8 filename', () => {
    const header = contentDisposition('راهنما "نسخه" ۱.pdf');
    expect(header.startsWith('attachment; filename="')).toBe(true);
    expect(header).not.toContain('"نسخه"');
    expect(header).toContain(`filename*=UTF-8''${encodeURIComponent('راهنما "نسخه" ۱.pdf')}`);
    expect(contentDisposition('')).toBe("attachment; filename=\"download\"; filename*=UTF-8''download");
  });
});
