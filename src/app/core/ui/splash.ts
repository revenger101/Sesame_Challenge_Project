import { inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter, take } from 'rxjs';

/** Longer than the fade of `.splash` in index.html. */
const REMOVE_AFTER_MS = 400;

/**
 * Removes the splash screen of index.html once the first page is ready, that is
 * after the guards have resolved the session. If the app never gets there, the
 * splash stays and tells the person to check the connection.
 */
export function hideSplashWhenReady(): void {
  const splash = document.getElementById('splash');
  if (!splash) return;
  inject(Router)
    .events.pipe(
      filter((event) => event instanceof NavigationEnd),
      take(1),
    )
    .subscribe(() => {
      splash.classList.add('splash--leaving');
      setTimeout(() => splash.remove(), REMOVE_AFTER_MS);
    });
}
