import { DestroyRef, inject, signal, type Signal } from '@angular/core';

/** Same breakpoint as the side menu (ion-split-pane when="lg"). */
const WIDE = '(min-width: 992px)';

/**
 * True on a computer, where the backoffice keeps its wide tables; false on a
 * phone or a tablet in portrait, where lists become compact rows. Follows
 * window resizes. Call it in an injection context (a field initialiser).
 */
export function wideScreen(): Signal<boolean> {
  if (typeof matchMedia !== 'function') return signal(true).asReadonly();
  const query = matchMedia(WIDE);
  const wide = signal(query.matches);
  const update = (e: MediaQueryListEvent) => wide.set(e.matches);
  query.addEventListener('change', update);
  inject(DestroyRef).onDestroy(() => query.removeEventListener('change', update));
  return wide.asReadonly();
}
