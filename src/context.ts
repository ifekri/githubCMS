import type { Session } from './lib/auth.ts';
import type { Cms } from './lib/cms.ts';
import type { SeoMeta } from './lib/seo.ts';
import type { Settings } from './types.ts';

export interface AppContext {
  cms: Cms;
  session: Session | null;
  settings: Settings;
  /** Absolute site base URL override (used by the build-time prerenderer). */
  siteUrl?: string;
  navigate(path: string): void;
  rerender(): void;
  setSession(session: Session | null): void;
  setSettings(settings: Settings): void;
  setTitle(title?: string): void;
  setSeo(meta: SeoMeta): void;
}

export const DEFAULT_SETTINGS: Settings = {
  id: 1,
  language: 'en',
  site_title: 'My Site',
  tagline: 'Thoughts, stories and ideas',
  description: '',
  footer_text: '',
  site_url: '',
  og_image: '',
  keywords: '',
  google_verification: '',
  bing_verification: '',
  private_mode: false,
  allowed_ips: '',
  allow_search_engines: true,
  updated_at: '',
};
