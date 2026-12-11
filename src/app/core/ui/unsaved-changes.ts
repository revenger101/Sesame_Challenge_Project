import { inject } from '@angular/core';
import type { CanDeactivateFn } from '@angular/router';

import { UiService } from './ui.service';

/** A page with an explicit "Enregistrer" button whose work can be lost by navigating away. */
export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
}

/**
 * Asks before leaving a page with unsaved changes (back button, menu, link).
 * Reloading or closing the tab is covered by `warnOnUnload` in the page itself.
 */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (page) => {
  if (!page?.hasUnsavedChanges()) return true;
  return inject(UiService).confirm({
    header: 'Quitter sans enregistrer ?',
    message: 'Vos modifications seront perdues.',
    confirmText: 'Quitter',
    destructive: true,
  });
};

/** `host` listener body for `window:beforeunload`: the browser shows its own prompt. */
export function warnOnUnload(page: HasUnsavedChanges, event: BeforeUnloadEvent): void {
  if (page.hasUnsavedChanges()) event.preventDefault();
}
