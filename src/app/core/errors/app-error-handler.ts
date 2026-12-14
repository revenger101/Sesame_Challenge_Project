import { inject, Injectable, Injector, type ErrorHandler } from '@angular/core';

import { isOutdatedApp } from '../../domain/error-report';

import { ErrorReporter } from './error-reporter.service';
import { onUnexpectedError } from './unexpected';

const RELOADED_KEY = 'challenge.reloadedAt';
const RELOAD_PAUSE_MS = 60_000;

/**
 * Last stop of every error nobody caught (templates, promises, events). Angular
 * creates it before anything else, hence the reporter resolved on first use.
 */
@Injectable()
export class AppErrorHandler implements ErrorHandler {
  private readonly injector = inject(Injector);

  constructor() {
    onUnexpectedError((err) => this.report(err));
  }

  handleError(err: unknown): void {
    console.error(err);
    if (isOutdatedApp(err)) this.reloadOnce();
    else this.report(err);
  }

  private report(err: unknown): void {
    try {
      this.injector.get(ErrorReporter).report(err);
    } catch (e) {
      console.warn('Error report not sent', e);
    }
  }

  /** A page of the previous version no longer exists after a deployment: load the new one. */
  private reloadOnce(): void {
    if (!navigator.onLine) return;
    try {
      if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY)) < RELOAD_PAUSE_MS) return;
      sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
    } catch {
      return; // storage blocked: a reload loop would be worse
    }
    location.reload();
  }
}
