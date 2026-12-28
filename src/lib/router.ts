export interface ParsedRoute {
  path: string;
  segments: string[];
  query: URLSearchParams;
}

declare const __BASE_PATH__: string | undefined;

function normalizeBase(raw: string): string {
  let value = (raw || '').trim();
  if (!value || value === '.' || value === './' || value === '/') return '';
  if (!value.startsWith('/')) value = `/${value}`;
  return value.replace(/\/+$/, '');
}

/** Runtime base path without a trailing slash (e.g. `/githubCMS` or `''` at the domain root). */
export function basePrefix(): string {
  if (typeof __BASE_PATH__ === 'string') return normalizeBase(__BASE_PATH__);
  if (typeof process !== 'undefined' && process.env?.BASE_PATH) return normalizeBase(process.env.BASE_PATH);
  return '';
}

function toSegments(path: string): string[] {
  return path
    .split('/')
    .filter(Boolean)
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    });
}

function parseQuery(search: string): URLSearchParams {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  return new URLSearchParams(raw);
}

/** Parses a History API location, stripping the deployment base path. */
export function parsePath(pathname: string, search = '', base = basePrefix()): ParsedRoute {
  let p = pathname || '/';
  const prefix = normalizeBase(base);
  if (prefix && (p === prefix || p === `${prefix}/`)) p = '/';
  else if (prefix && p.startsWith(`${prefix}/`)) p = p.slice(prefix.length);
  if (!p.startsWith('/')) p = `/${p}`;
  return { path: p, segments: toSegments(p), query: parseQuery(search) };
}

/** Legacy hash URLs (`#/post/slug`) are still parsed so old shared links can be redirected. */
export function parseHash(hash: string): ParsedRoute {
  let h = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!h.startsWith('/')) h = `/${h}`;
  const qi = h.indexOf('?');
  const rawPath = qi >= 0 ? h.slice(0, qi) : h;
  const query = new URLSearchParams(qi >= 0 ? h.slice(qi + 1) : '');
  return { path: rawPath || '/', segments: toSegments(rawPath || '/'), query };
}

/** App route (without deployment base) plus serialized query string, for `navigate()`. */
export function routeWithQuery(path: string, query?: Record<string, string | number | undefined | null>): string {
  let p = path.trim() || '/';
  if (!p.startsWith('/')) p = `/${p}`;
  const qi = p.indexOf('?');
  const existing = qi >= 0 ? p.slice(qi + 1) : '';
  if (qi >= 0) p = p.slice(0, qi);
  const qs = new URLSearchParams(existing);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') qs.set(key, String(value));
      else if (value === undefined || value === null || value === '') qs.delete(key);
    }
  }
  const suffix = qs.toString();
  return `${p || '/'}${suffix ? `?${suffix}` : ''}`;
}

/** Converts an app URL (path + optional query) into the browser URL including the base path. */
export function browserUrl(appPath: string): string {
  const p = appPath.startsWith('/') ? appPath : `/${appPath}`;
  return `${basePrefix()}${p}`;
}

/** Builds an href for links: base path + app path + query. */
export function buildPath(path: string, query?: Record<string, string | number | undefined | null>): string {
  return browserUrl(routeWithQuery(path, query));
}

/** App path to navigate to after login when the user tried to open an admin URL while logged out. */
export function loginRedirectTarget(route: ParsedRoute): string | null {
  const [first, second] = route.segments;
  if (first === 'admin' && second !== 'login') return route.path + (route.query.toString() ? `?${route.query}` : '');
  if (first === 'login') return route.query.get('next');
  return null;
}
