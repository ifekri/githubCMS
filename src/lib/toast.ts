let container: HTMLElement | null = null;

export type ToastKind = 'success' | 'error' | 'info';

export function toast(message: string, kind: ToastKind = 'success'): void {
  if (typeof document === 'undefined') return;
  if (!container) {
    container = document.createElement('div');
    container.className = 'toasts';
    container.setAttribute('role', 'status');
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.textContent = message;
  container.appendChild(el);
  window.setTimeout(() => {
    el.classList.add('toast-out');
    window.setTimeout(() => el.remove(), 200);
  }, 3200);
}
