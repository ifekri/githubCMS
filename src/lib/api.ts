export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;

  constructor(status: number, message: string, code = 'error', fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

import type { Language } from '../types.ts';
import { translate } from './i18n.ts';

export type QueryParams = Record<string, string | number | undefined | null>;

export interface RequestOptions {
  query?: QueryParams;
  body?: unknown;
}

/** Thin fetch wrapper for the CMS REST API: JSON in/out, Bearer auth, typed errors. */
export class ApiClient {
  readonly baseUrl: string;
  /** Language used for Accept-Language and client-side fallback messages. */
  lang: Language = 'en';
  private token: string | null = null;
  private readonly fetchImpl: typeof fetch;

  constructor(baseUrl: string, fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  setLang(lang: Language): void {
    this.lang = lang;
  }

  async request<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, opts: RequestOptions = {}): Promise<T> {
    const url = new URL(this.baseUrl + path);
    if (opts.query) {
      for (const [key, value] of Object.entries(opts.query)) {
        if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
      }
    }
    const headers: Record<string, string> = { 'Accept-Language': this.lang };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.token) headers.Authorization = `Bearer ${this.token}`;

    let res: Response;
    try {
      res = await this.fetchImpl(url.toString(), {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
    } catch {
      throw new ApiError(0, translate(this.lang, 'error.network'), 'network_error');
    }
    return this.parse<T>(res);
  }

  /** POST a raw body (image upload) with auth headers. */
  async upload<T>(path: string, body: Blob, headers: Record<string, string> = {}): Promise<T> {
    const finalHeaders: Record<string, string> = { ...headers, 'Accept-Language': this.lang };
    if (this.token) finalHeaders.Authorization = `Bearer ${this.token}`;
    let res: Response;
    try {
      res = await this.fetchImpl(new URL(this.baseUrl + path).toString(), { method: 'POST', headers: finalHeaders, body });
    } catch {
      throw new ApiError(0, translate(this.lang, 'error.network'), 'network_error');
    }
    return this.parse<T>(res);
  }

  private async parse<T>(res: Response): Promise<T> {
    if (res.status === 204) return undefined as T;

    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      // non-JSON response (e.g. proxy error page) — fall through with null
    }

    if (!res.ok) {
      const err = (data ?? {}) as { error?: string; code?: string; fields?: Record<string, string> };
      throw new ApiError(res.status, err.error ?? translate(this.lang, 'error.server', { status: res.status }), err.code ?? 'error', err.fields);
    }
    return data as T;
  }

  get<T>(path: string, query?: QueryParams): Promise<T> {
    return this.request<T>('GET', path, { query });
  }

  post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('POST', path, { body });
  }

  patch<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('PATCH', path, { body });
  }

  put<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('PUT', path, { body });
  }

  delete(path: string): Promise<void> {
    return this.request<void>('DELETE', path);
  }
}
