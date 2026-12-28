import { describe, expect, it } from 'vitest';
import {
  clientIp,
  evaluateAccess,
  ipAllowed,
  isIndexingLocked,
  isSearchBot,
  normalizeAllowedIps,
} from '../server/src/access.ts';

const settings = (patch: Partial<{ private_mode: boolean; allowed_ips: string; allow_search_engines: boolean }> = {}) => ({
  private_mode: false,
  allowed_ips: '',
  allow_search_engines: true,
  ...patch,
});

describe('access helpers', () => {
  it('normalizes and validates IPv4, IPv6 and CIDR allow lists', () => {
    expect(normalizeAllowedIps(' 203.0.113.10, 203.0.113.10\n198.51.100.0/24 ')).toEqual({
      ok: true,
      value: '203.0.113.10\n198.51.100.0/24',
    });
    expect(normalizeAllowedIps('2001:DB8::1\n::1')).toEqual({ ok: true, value: '2001:db8::1\n::1' });
    expect(normalizeAllowedIps('')).toEqual({ ok: true, value: '' });
    for (const bad of ['1.2.3', '256.1.1.1', '1.2.3.4/33', '2001:db8::/129', 'example.com', '1.2.3.4/abc']) {
      expect(normalizeAllowedIps(`203.0.113.10\n${bad}`)).toEqual({ ok: false, invalid: bad });
    }
  });

  it('matches exact addresses, CIDR ranges, IPv6 and IPv4-mapped clients', () => {
    const list = '203.0.113.10\n198.51.100.0/24\n2001:db8::/32\n::ffff:192.0.2.0/120';
    expect(ipAllowed('203.0.113.10', list)).toBe(true);
    expect(ipAllowed('203.0.113.11', list)).toBe(false);
    expect(ipAllowed('198.51.100.200', list)).toBe(true);
    expect(ipAllowed('198.51.101.1', list)).toBe(false);
    expect(ipAllowed('2001:db8:1234::5', list)).toBe(true);
    expect(ipAllowed('2001:db9::1', list)).toBe(false);
    expect(ipAllowed('::ffff:203.0.113.10', list)).toBe(true);
    expect(ipAllowed('::ffff:192.0.2.99', list)).toBe(true);
    expect(ipAllowed('not-an-ip', list)).toBe(false);
    expect(ipAllowed('203.0.113.10', '')).toBe(false);
  });

  it('takes the last forwarded hop and falls back to x-real-ip', () => {
    const req = (headers: Record<string, string>) => new Request('http://localhost/', { headers });
    expect(clientIp(req({ 'x-forwarded-for': 'spoofed, 203.0.113.10' }))).toBe('203.0.113.10');
    expect(clientIp(req({ 'x-forwarded-for': '203.0.113.10' }))).toBe('203.0.113.10');
    expect(clientIp(req({ 'x-real-ip': '2001:db8::1' }))).toBe('2001:db8::1');
    expect(clientIp(req({}))).toBe('');
  });

  it('detects common search engine crawlers but not regular browsers', () => {
    expect(isSearchBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(true);
    expect(isSearchBot('Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)')).toBe(true);
    expect(isSearchBot('Mozilla/5.0 (compatible; YandexBot/3.0)')).toBe(true);
    expect(isSearchBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36')).toBe(false);
    expect(isSearchBot('curl/8.7.1')).toBe(false);
  });

  it('evaluates private mode, crawler blocking and authenticated bypass', () => {
    const req = (ip: string, ua = 'Mozilla/5.0') =>
      new Request('http://localhost/collections/posts', { headers: { 'x-forwarded-for': ip, 'user-agent': ua } });
    const locked = settings({ private_mode: true, allowed_ips: '203.0.113.10', allow_search_engines: false });
    expect(evaluateAccess(locked, req('203.0.113.10'), false)).toMatchObject({ allowed: true, client_ip: '203.0.113.10' });
    expect(evaluateAccess(locked, req('192.0.2.5'), false)).toMatchObject({ allowed: false });
    expect(evaluateAccess(locked, req('203.0.113.10', 'Googlebot/2.1'), false)).toMatchObject({ allowed: false });
    expect(evaluateAccess(locked, req('192.0.2.5', 'Googlebot/2.1'), true)).toMatchObject({ allowed: true });
    expect(evaluateAccess(settings({ allow_search_engines: false }), req('192.0.2.5', 'Googlebot/2.1'), false).allowed).toBe(false);
    expect(evaluateAccess(settings({ allow_search_engines: false }), req('192.0.2.5'), false).allowed).toBe(true);
    expect(isIndexingLocked(settings({ private_mode: true }))).toBe(true);
    expect(isIndexingLocked(settings({ allow_search_engines: false }))).toBe(true);
    expect(isIndexingLocked(settings())).toBe(false);
  });
});
