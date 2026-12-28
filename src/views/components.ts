import { formatNumber } from '../lib/format.ts';
import { html, raw, type SafeHtml } from '../lib/html.ts';
import { translator, type Translator } from '../lib/i18n.ts';
import type { Language } from '../types.ts';

/** Kept for compatibility with older call sites; prefer `formatNumber(n, lang)`. */
export function faNum(n: number): string {
  return formatNumber(n, 'fa');
}

export function paginationHtml(
  page: number,
  totalPages: number,
  hrefFor: (page: number) => string,
  t: Translator = translator('en'),
  lang: Language = 'en',
): SafeHtml {
  if (totalPages <= 1) return raw('');
  const prev =
    page > 1
      ? html`<a class="btn btn-sm btn-outline pagination-link" href="${hrefFor(page - 1)}"><span class="arrow arrow-prev" aria-hidden="true">→</span>${t('common.prev')}</a>`
      : html`<span class="btn btn-sm btn-outline pagination-link is-disabled" aria-disabled="true"><span class="arrow arrow-prev" aria-hidden="true">→</span>${t('common.prev')}</span>`;
  const next =
    page < totalPages
      ? html`<a class="btn btn-sm btn-outline pagination-link" href="${hrefFor(page + 1)}">${t('common.next')}<span class="arrow" aria-hidden="true">→</span></a>`
      : html`<span class="btn btn-sm btn-outline pagination-link is-disabled" aria-disabled="true">${t('common.next')}<span class="arrow" aria-hidden="true">→</span></span>`;
  return html`<nav class="pagination" aria-label="${t('common.pagination')}">
    ${prev}
    <span class="pagination-info muted">${t('common.pageOf', { page: formatNumber(page, lang), total: formatNumber(totalPages, lang) })}</span>
    ${next}
  </nav>`;
}

export function statusBadge(status: 'draft' | 'published', t: Translator = translator('en')): SafeHtml {
  return status === 'published'
    ? html`<span class="badge badge-green">${t('admin.published')}</span>`
    : html`<span class="badge badge-amber">${t('admin.draft')}</span>`;
}

export function emptyState(title: string, hint: string, action: SafeHtml = raw('')): SafeHtml {
  return html`<div class="empty-state">
    <p class="empty-title">${title}</p>
    <p class="muted">${hint}</p>
    ${action}
  </div>`;
}

export function errorBox(message: string): SafeHtml {
  return html`<div class="alert alert-error" role="alert">${message}</div>`;
}
