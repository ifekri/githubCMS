import { ApiError } from './api.ts';
import { domLang, translate } from './i18n.ts';
import { toast } from './toast.ts';

/**
 * Wires a form's submit event: prevents default, guards against double submit,
 * shows API field errors inline and everything else as a toast.
 */
export function bindSubmit(
  form: HTMLFormElement,
  handler: (data: FormData, submitter: HTMLButtonElement | null) => Promise<void>,
): void {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submitter = (event.submitter as HTMLButtonElement | null) ?? form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submitter?.disabled) return;
    clearFieldErrors(form);
    if (submitter) submitter.disabled = true;
    form.classList.add('is-loading');
    try {
      await handler(new FormData(form), submitter);
    } catch (err) {
      showFormError(form, err);
    } finally {
      form.classList.remove('is-loading');
      if (submitter) submitter.disabled = false;
    }
  });
}

export function clearFieldErrors(form: HTMLFormElement): void {
  form.querySelectorAll<HTMLElement>('[data-field]').forEach((wrap) => {
    wrap.classList.remove('has-error');
    const slot = wrap.querySelector<HTMLElement>('.field-error');
    if (slot) slot.textContent = '';
  });
  const general = form.querySelector<HTMLElement>('.form-error');
  if (general) general.textContent = '';
}

export function showFormError(form: HTMLFormElement, err: unknown): void {
  if (err instanceof ApiError && err.fields && Object.keys(err.fields).length) {
    form.querySelectorAll<HTMLElement>('[data-field]').forEach((wrap) => {
      const message = err.fields?.[wrap.dataset.field ?? ''];
      if (!message) return;
      wrap.classList.add('has-error');
      const slot = wrap.querySelector<HTMLElement>('.field-error');
      if (slot) slot.textContent = message;
    });
    form.querySelector<HTMLElement>('[data-field].has-error input, [data-field].has-error textarea, [data-field].has-error select')?.focus();
    toast(err.message, 'error');
    return;
  }
  const general = form.querySelector<HTMLElement>('.form-error');
  const message = err instanceof Error && err.message ? err.message : translate(domLang(), 'common.errorUnknown');
  if (general) general.textContent = message;
  toast(message, 'error');
}

export function fieldValue(form: HTMLFormElement, name: string): string {
  const el = form.elements.namedItem(name);
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return el.value;
  return '';
}
