import type { AppContext } from '../context.ts';
import { saveSession } from '../lib/auth.ts';
import { bindSubmit, fieldValue } from '../lib/forms.ts';
import { html, setHtml } from '../lib/html.ts';
import { langOf, translator } from '../lib/i18n.ts';
import { buildPath } from '../lib/router.ts';
import { toast } from '../lib/toast.ts';

export function renderLogin(root: HTMLElement, ctx: AppContext, nextPath: string): void {
  const s = ctx.settings;
  const lang = langOf(s);
  const t = translator(lang);
  ctx.setSeo({ title: t('login.seoTitle', { site: s.site_title }), noindex: true });
  setHtml(
    root,
    html`<div class="auth-page">
      <div class="auth-card card">
        <a class="brand auth-brand" href="${buildPath('/')}">
          <span class="brand-mark" aria-hidden="true">${s.site_title.slice(0, 1)}</span>
          <span class="brand-text">${s.site_title}</span>
        </a>
        <div class="auth-head">
          <h1>${t('login.title')}</h1>
          <p class="muted">${t('login.lead')}</p>
        </div>
        <form id="login-form" novalidate>
          <p class="form-error" role="alert"></p>
          <div class="field" data-field="email">
            <label for="email">${t('login.email')}</label>
            <input id="email" name="email" type="email" autocomplete="username" dir="ltr" required placeholder="admin@example.com">
            <span class="field-error"></span>
          </div>
          <div class="field" data-field="password">
            <label for="password">${t('login.password')}</label>
            <input id="password" name="password" type="password" autocomplete="current-password" dir="ltr" required>
            <span class="field-error"></span>
          </div>
          <button class="btn btn-primary btn-block" type="submit">${t('login.submit')}</button>
        </form>
        <p class="auth-back"><a href="${buildPath('/')}"><span class="arrow arrow-prev" aria-hidden="true">←</span>${t('login.back')}</a></p>
      </div>
    </div>`,
  );

  const form = root.querySelector<HTMLFormElement>('#login-form');
  if (!form) return;
  bindSubmit(form, async () => {
    const email = fieldValue(form, 'email').trim();
    const password = fieldValue(form, 'password');
    if (!email || !password) {
      toast(t('login.required'), 'error');
      return;
    }
    const res = await ctx.cms.login(email, password);
    ctx.cms.api.setToken(res.token);
    saveSession(res);
    ctx.setSession(res);
    toast(t('login.welcome', { name: res.user.name || res.user.email }));
    ctx.navigate(nextPath || '/admin');
  });
  root.querySelector<HTMLInputElement>('#email')?.focus();
}
