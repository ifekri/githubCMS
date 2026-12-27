export interface ParsedRoute {
  path: string;
  segments: string[];
  query: URLSearchParams;
}

/** Hash-based routing keeps GitHub Pages deep links working without server rewrites. */
export function parseHash(hash: string): ParsedRoute {
  let h = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!h.startsWith('/')) h = `/${h}`;
  const qi = h.indexOf('?');
  const rawPath = qi >= 0 ? h.slice(0, qi) : h;
  const query = new URLSearchParams(qi >= 0 ? h.slice(qi + 1) : '');
  const segments = rawPath
    .split('/')
    .filter(Boolean)
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    });
  return { path: rawPath || '/', segments, query };
}

export function buildHash(path: string, query?: Record<string, string | number | undefined | null>): string {
  const qs = new URLSearchParams();
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') qs.set(key, String(value));
    }
  }
  const suffix = qs.toString();
  return `#${path}${suffix ? `?${suffix}` : ''}`;
}

/** Hash to navigate to after login when the user tried to open an admin URL while logged out. */
export function loginRedirectTarget(route: ParsedRoute): string | null {
  const [first, second] = route.segments;
  if (first === 'admin' && second !== 'login') return route.path + (route.query.toString() ? `?${route.query}` : '');
  if (first === 'login') return route.query.get('next');
  return null;
}
