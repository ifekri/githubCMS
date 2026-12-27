import type { Session } from './lib/auth.ts';
import type { Cms } from './lib/cms.ts';
import type { Settings } from './types.ts';

export interface AppContext {
  cms: Cms;
  session: Session | null;
  settings: Settings;
  navigate(path: string): void;
  rerender(): void;
  setSession(session: Session | null): void;
  setSettings(settings: Settings): void;
  setTitle(title?: string): void;
}

export const DEFAULT_SETTINGS: Settings = {
  id: 1,
  site_title: 'سایت من',
  tagline: 'مدیریت محتوا با گیت‌هاب پیجز و پایگاه‌داده ابری',
  description: '',
  footer_text: '',
  updated_at: '',
};
