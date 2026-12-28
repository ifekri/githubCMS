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
  site_title: 'سایت من',
  tagline: 'مدیریت محتوا با گیت‌هاب پیجز و پایگاه‌داده ابری',
  description: '',
  footer_text: '',
  site_url: '',
  og_image: '',
  keywords: '',
  google_verification: '',
  bing_verification: '',
  updated_at: '',
};
