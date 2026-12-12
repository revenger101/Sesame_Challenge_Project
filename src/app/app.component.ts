import { Component, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { IonApp, IonRouterOutlet } from '@ionic/angular';

import { DeviceNotificationsService } from './core/notifications/device-notifications.service';
import { SessionService } from './core/session/session.service';
import { hideSplashWhenReady } from './core/ui/splash';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet],
})
export class AppComponent {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);

  constructor() {
    hideSplashWhenReady();

    // Starts push registration and local reminders once a session is ready.
    inject(DeviceNotificationsService).start();

    // Follows session changes that happen while the app is open: sign-out,
    // e-mail verified, removal from the roster, role or edition change.
    effect(() => {
      const status = this.session.status();
      const url = this.router.url;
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
