import type { AppContext } from '../context.ts';
import { saveSession } from '../lib/auth.ts';
import { bindSubmit, fieldValue } from '../lib/forms.ts';
import { html, setHtml } from '../lib/html.ts';
import { buildPath } from '../lib/router.ts';
import { toast } from '../lib/toast.ts';

export function renderLogin(root: HTMLElement, ctx: AppContext, nextPath: string): void {
  const s = ctx.settings;
  ctx.setSeo({ title: `ورود به پنل مدیریت | ${s.site_title}`, noindex: true });
  setHtml(
    root,
    html`<div class="auth-page">
      <div class="auth-card card">
        <a class="brand auth-brand" href="${buildPath('/')}">
          <span class="brand-mark">${s.site_title.slice(0, 1)}</span>
          <span class="brand-text">${s.site_title}</span>
        </a>
        <h1>ورود به پنل مدیریت</h1>
        <p class="muted">برای مدیریت نوشته‌ها، برگه‌ها و تنظیمات وارد شوید.</p>
        <form id="login-form" novalidate>
          <p class="form-error" role="alert"></p>
          <div class="field" data-field="email">
            <label for="email">ایمیل</label>
            <input id="email" name="email" type="email" autocomplete="username" dir="ltr" required placeholder="admin@example.com">
            <span class="field-error"></span>
          </div>
          <div class="field" data-field="password">
            <label for="password">رمز عبور</label>
            <input id="password" name="password" type="password" autocomplete="current-password" dir="ltr" required>
            <span class="field-error"></span>
          </div>
          <button class="btn btn-primary btn-block" type="submit">ورود</button>
        </form>
        <p class="auth-back"><a href="${buildPath('/')}">بازگشت به سایت</a></p>
      </div>
    </div>`,
  );

  const form = root.querySelector<HTMLFormElement>('#login-form');
  if (!form) return;
  bindSubmit(form, async () => {
    const email = fieldValue(form, 'email').trim();
    const password = fieldValue(form, 'password');
    if (!email || !password) {
      toast('ایمیل و رمز عبور را وارد کنید', 'error');
      return;
    }
    const res = await ctx.cms.login(email, password);
    ctx.cms.api.setToken(res.token);
    saveSession(res);
    ctx.setSession(res);
    toast(`خوش آمدید، ${res.user.name || res.user.email}`);
    ctx.navigate(nextPath || '/admin');
  });
  root.querySelector<HTMLInputElement>('#email')?.focus();
}
