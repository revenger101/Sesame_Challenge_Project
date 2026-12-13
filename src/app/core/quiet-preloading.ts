import { Injectable } from '@angular/core';
import type { PreloadingStrategy, Route } from '@angular/router';
import { switchMap, timer, type Observable } from 'rxjs';

/** Time left to the current page (its data, fonts and images) before the others are fetched. */
const DELAY_MS = 4000;

/**
 * Preloads every page so that navigation is instant, but only once the page the
 * person is waiting for is there: on a slow phone the two compete for the network.
 */
@Injectable({ providedIn: 'root' })
export class QuietPreloading implements PreloadingStrategy {
  preload(_route: Route, load: () => Observable<unknown>): Observable<unknown> {
    return timer(DELAY_MS).pipe(switchMap(load));
  }
}
