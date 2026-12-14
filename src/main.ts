import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { ErrorHandler, isDevMode, LOCALE_ID, provideBrowserGlobalErrorListeners } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import {
  provideRouter,
  RouteReuseStrategy,
  withComponentInputBinding,
  withPreloading,
  withRouterConfig,
} from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { Capacitor } from '@capacitor/core';
import { IonicRouteStrategy, provideIonicAngular } from '@ionic/angular';

import { AppComponent } from './app/app.component';
import { routes } from './app/app.routes';
import { AppErrorHandler } from './app/core/errors/app-error-handler';
import { provideFirebase } from './app/core/firebase/firebase.providers';
import { registerIcons } from './app/core/icons';
import { QuietPreloading } from './app/core/quiet-preloading';
import { environment } from './environments/environment';

registerLocaleData(localeFr);
registerIcons();

bootstrapApplication(AppComponent, {
  providers: [
    // Uncaught errors, including those outside Angular, reach the admins.
    provideBrowserGlobalErrorListeners(),
    { provide: ErrorHandler, useClass: AppErrorHandler },
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    { provide: LOCALE_ID, useValue: 'fr-FR' },
    provideIonicAngular({
      mode: 'md',
      backButtonText: 'Retour',
      // Page, menu and dialog transitions follow the system's reduced-motion setting.
      animated: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    }),
    provideRouter(
      routes,
      withPreloading(QuietPreloading),
      withComponentInputBinding(),
      // A back navigation cancelled by unsavedChangesGuard keeps the browser history in place.
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    provideFirebase(environment),
    // PWA: offline app shell on the web. The Android app ships its files, so no service worker there.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode() && !Capacitor.isNativePlatform(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
}).catch((err) => console.error(err));
