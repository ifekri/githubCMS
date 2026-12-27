export interface AppConfig {
  apiUrl: string;
}

/**
 * Runtime configuration lives in `public/token.json` (deployed next to index.html), so the
 * backend address can be changed on GitHub Pages without rebuilding. Only ever put public
 * values there (the API URL) — database credentials stay on the API server.
 */
export async function loadConfig(
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
  baseUrl: string = import.meta.env.BASE_URL,
): Promise<AppConfig> {
  try {
    const res = await fetchImpl(`${baseUrl}token.json`, { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as { apiUrl?: unknown };
      if (typeof data.apiUrl === 'string' && data.apiUrl.trim()) {
        return { apiUrl: data.apiUrl.trim().replace(/\/+$/, '') };
      }
    }
  } catch {
    // fall through to the build-time env value
  }
  const envUrl = import.meta.env.VITE_API_URL;
  if (typeof envUrl === 'string' && envUrl.trim()) {
    return { apiUrl: envUrl.trim().replace(/\/+$/, '') };
  }
  throw new Error('آدرس سرور API تنظیم نشده است. فایل public/token.json را ویرایش کنید (کلید apiUrl).');
}
