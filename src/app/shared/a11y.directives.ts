import { Directive } from '@angular/core';

/**
 * Icons always sit next to a text or inside a labelled button, so screen readers
 * must skip them (Ionic exposes them as unnamed images). An icon that carries
 * meaning on its own gets an `aria-label`, and this directive leaves it alone.
 */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector -- it targets an Ionic element
  selector: 'ion-icon:not([aria-label]):not([aria-hidden])',
  host: { 'aria-hidden': 'true' },
})
export class DecorativeIconDirective {}

/** Loading bars are announced as « Chargement » instead of an unnamed progress bar. */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector -- it targets an Ionic element
  selector: 'ion-progress-bar:not([aria-label])',
  host: { 'aria-label': 'Chargement' },
})
export class LoadingBarDirective {}
