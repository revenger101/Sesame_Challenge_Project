import { Injectable, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/**
 * Version of the installed Android app, shown under the sign-in screens and in the
 * menu: the first thing to ask when someone reports a problem. Null on the website,
 * which is always the latest version.
 */
@Injectable({ providedIn: 'root' })
export class AppVersionService {
  readonly label = signal<string | null>(null);

  constructor() {
    if (!Capacitor.isNativePlatform()) return;
    App.getInfo()
      .then(({ version, build }) => this.label.set(`Version ${version} (${build})`))
      .catch(() => undefined);
  }
}
