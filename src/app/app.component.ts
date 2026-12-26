import { Location } from '@angular/common';
import { Component, effect, inject, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { IonApp, IonRouterOutlet, Platform } from '@ionic/angular';

import { DeviceNotificationsService } from './core/notifications/device-notifications.service';
import { SessionService } from './core/session/session.service';
import { AppUpdateService } from './core/ui/app-update.service';
import { InstallService } from './core/ui/install.service';
import { hideSplashWhenReady } from './core/ui/splash';
import { ThemeService } from './core/ui/theme.service';

/** Pages open to everyone, whatever the session: never redirected. */
const OPEN_PAGES = ['/auth/action', '/installer'];

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet],
})
export class AppComponent {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly outlet = viewChild.required(IonRouterOutlet);

  constructor() {
    inject(ThemeService).start();
    hideSplashWhenReady();
    inject(InstallService).listen();
    inject(AppUpdateService).start();

    // Starts push registration and local reminders once a session is ready.
    inject(DeviceNotificationsService).start();

    // Back button of Android on the sign-in pages (signed in: shell.page.ts).
    inject(Platform).backButton.subscribeWithPriority(5, () => {
      if (this.outlet().canGoBack()) void this.outlet().pop();
      else void App.minimizeApp();
    });

    // Follows session changes that happen while the app is open: sign-out,
    // e-mail verified, removal from the roster, role or edition change.
    effect(() => {
      const status = this.session.status();
      const url = this.router.url;
      // The address bar, not router.url: the first navigation may still be in progress.
      const path = this.location.path();
      if (OPEN_PAGES.some((page) => path.startsWith(page))) return;
      const inApp = url.startsWith('/app');
      switch (status) {
        case 'signedOut':
          if (inApp || url.startsWith('/auth/verify') || url.startsWith('/auth/not-allowed'))
            void this.router.navigateByUrl('/auth/login');
          break;
        case 'unverified':
          if (!url.startsWith('/auth/verify')) void this.router.navigateByUrl('/auth/verify');
          break;
        case 'notAllowed':
        case 'noEdition':
          if (!url.startsWith('/auth/not-allowed')) void this.router.navigateByUrl('/auth/not-allowed');
          break;
        case 'ready':
          if (url.startsWith('/auth')) void this.router.navigateByUrl('/app/home');
          break;
        case 'loading':
          break;
      }
    });
  }
}
