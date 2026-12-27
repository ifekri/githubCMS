import { html, raw, type SafeHtml } from '../lib/html.ts';

export function faNum(n: number): string {
  return n.toLocaleString('fa-IR');
}

export function paginationHtml(page: number, totalPages: number, hrefFor: (page: number) => string): SafeHtml {
  if (totalPages <= 1) return raw('');
  const prev =
    page > 1
      ? html`<a class="btn btn-sm btn-outline" href="${hrefFor(page - 1)}">قبلی</a>`
      : html`<span class="btn btn-sm btn-outline is-disabled" aria-disabled="true">قبلی</span>`;
  const next =
    page < totalPages
      ? html`<a class="btn btn-sm btn-outline" href="${hrefFor(page + 1)}">بعدی</a>`
      : html`<span class="btn btn-sm btn-outline is-disabled" aria-disabled="true">بعدی</span>`;
  return html`<nav class="pagination" aria-label="صفحه‌بندی">
    ${prev}
    <span class="pagination-info muted">صفحه ${faNum(page)} از ${faNum(totalPages)}</span>
    ${next}
  </nav>`;
}

export function statusBadge(status: 'draft' | 'published'): SafeHtml {
  return status === 'published'
    ? html`<span class="badge badge-green">منتشرشده</span>`
    : html`<span class="badge badge-amber">پیش‌نویس</span>`;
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
