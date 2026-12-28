export interface AccessSettings {
  private_mode: boolean;
  allowed_ips: string;
  allow_search_engines: boolean;
}

export interface AccessInfo {
  allowed: boolean;
  private_mode: boolean;
  allow_search_engines: boolean;
  client_ip: string;
}

interface ParsedIp {
  version: 4 | 6;
  value: bigint;
}

interface ParsedRule extends ParsedIp {
  prefix: number;
}

function parseV4(raw: string): bigint | null {
  const parts = raw.split('.');
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = (value << 8n) | BigInt(n);
  }
  return value;
}

function parseV6(raw: string): bigint | null {
  if (!raw.includes(':') || raw.includes('%')) return null;
  let ip = raw.toLowerCase();
  const lastColon = ip.lastIndexOf(':');
  const tail = ip.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseV4(tail);
    if (v4 === null) return null;
    const hi = Number((v4 >> 16n) & 0xffffn).toString(16);
    const lo = Number(v4 & 0xffffn).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const doubleColons = ip.split('::').length - 1;
  if (doubleColons > 1) return null;
  let groups: string[];
  if (doubleColons === 1) {
    const [left, right] = ip.split('::');
    const l = left ? left.split(':') : [];
    const r = right ? right.split(':') : [];
    const missing = 8 - l.length - r.length;
    if (missing < 1) return null;
    groups = [...l, ...Array.from({ length: missing }, () => '0'), ...r];
  } else {
    groups = ip.split(':');
    if (groups.length !== 8) return null;
  }
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    value = (value << 16n) | BigInt(Number.parseInt(group, 16));
  }
  return value;
}

function parseIp(raw: string): ParsedIp | null {
  const text = raw.trim();
  if (!text) return null;
  if (text.includes(':')) {
    const value = parseV6(text);
    if (value === null) return null;
    // ::ffff:a.b.c.d is an IPv4 client reported by dual-stack proxies.
    if (value >> 32n === 0xffffn) return { version: 4, value: value & 0xffffffffn };
    return { version: 6, value };
  }
  const value = parseV4(text);
  return value === null ? null : { version: 4, value };
}

function parseRule(entry: string): ParsedRule | null {
  const [ipPart, prefixPart, extra] = entry.split('/');
  if (extra !== undefined || !ipPart) return null;
  let ip: ParsedIp;
  let originalBits: 32 | 128;
  let mappedFromV6 = false;
  if (ipPart.includes(':')) {
    const v6 = parseV6(ipPart);
    if (v6 === null) return null;
    originalBits = 128;
    if (v6 >> 32n === 0xffffn) {
      ip = { version: 4, value: v6 & 0xffffffffn };
      mappedFromV6 = true;
    } else {
      ip = { version: 6, value: v6 };
    }
  } else {
    const v4 = parseV4(ipPart);
    if (v4 === null) return null;
    ip = { version: 4, value: v4 };
    originalBits = 32;
  }
  let prefix: number = originalBits;
  if (prefixPart !== undefined) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(prefixPart)) return null;
    prefix = Number(prefixPart);
    if (prefix > originalBits) return null;
  }
  if (mappedFromV6) {
    if (prefix < 96) return null;
    prefix -= 96;
  }
  return { ...ip, prefix };
}

function ipMatchesRule(ip: ParsedIp, rule: ParsedRule): boolean {
  if (ip.version !== rule.version) return false;
  const shift = BigInt((ip.version === 4 ? 32 : 128) - rule.prefix);
  return ip.value >> shift === rule.value >> shift;
}

/** Validates and canonicalizes a newline/space/comma separated allow list (IPv4, IPv6, CIDR). */
export function normalizeAllowedIps(raw: string): { ok: true; value: string } | { ok: false; invalid: string } {
  const entries = raw
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of entries) {
    if (!parseRule(entry)) return { ok: false, invalid: entry };
    const normalized = entry.toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return { ok: true, value: out.join('\n') };
}

/** True when the IP belongs to any allow-list entry (exact address or CIDR range). */
export function ipAllowed(ip: string, allowedRaw: string): boolean {
  const parsed = parseIp(ip);
  if (!parsed) return false;
  const entries = (allowedRaw ?? '').split(/[\s,;]+/).filter(Boolean);
  return entries.some((entry) => {
    const rule = parseRule(entry);
    return rule !== null && ipMatchesRule(parsed, rule);
  });
}

/** Client IP as last X-Forwarded-For hop (Neon's edge appends/replaces the real peer), then X-Real-IP. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const parts = forwarded
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    const last = parts[parts.length - 1];
    if (last) return last.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 64);
  }
  const real = request.headers.get('x-real-ip')?.trim();
  return real ? real.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 64) : '';
}

const BOT_UA = /googlebot|bingbot|msnbot|slurp|duckduckbot|baiduspider|yandex|sogou|exabot|applebot|google-inspectiontool|bingpreview|adsbot|mediapartners-google|crawler|spider|bot[\/\s_-]/i;

/** Conservative crawler detection for the search-engine access toggle. */
export function isSearchBot(userAgent: string): boolean {
  return BOT_UA.test(userAgent ?? '');
}

/** True when the site should stay out of search indexes entirely. */
export function isIndexingLocked(settings: Pick<AccessSettings, 'private_mode' | 'allow_search_engines'>): boolean {
  return Boolean(settings.private_mode) || settings.allow_search_engines === false;
}

export function evaluateAccess(settings: AccessSettings, request: Request, authenticated: boolean): AccessInfo {
  const ip = clientIp(request);
  const bot = isSearchBot(request.headers.get('user-agent') ?? '');
  let allowed = true;
  if (!authenticated) {
    if (settings.private_mode && !ipAllowed(ip, settings.allowed_ips ?? '')) allowed = false;
    if (settings.allow_search_engines === false && bot) allowed = false;
  }
  return {
    allowed,
    private_mode: Boolean(settings.private_mode),
    allow_search_engines: settings.allow_search_engines !== false,
    client_ip: ip,
  };
}
