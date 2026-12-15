import { inject, Injectable } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { ToastController } from '@ionic/angular';
import { filter } from 'rxjs';

import { type AndroidRelease, isNewer, latestReleaseApi, parseRelease } from '../../domain/android-release';
import { APP_ENV } from '../firebase/firebase.providers';

const CHECK_EVERY_MS = 60 * 60_000;
/** GitHub answers 60 anonymous requests an hour per address: the Android app asks at most every 6 hours. */
const ANDROID_CHECK_EVERY_MS = 6 * 60 * 60_000;
const APK_FILE = 'challenge-sesame.apk';

/**
 * New versions.
 * - Web app: the service worker downloads them in the background, but a page already open keeps
 *   running the old one: offer to reload (never force it, someone may be grading).
 * - Android app: it carries its own copy of the screens and cannot update itself. When the
 *   Android workflow has published a newer package, offer to download it.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly updates = inject(SwUpdate);
  private readonly toasts = inject(ToastController);
  private readonly apkUrl = inject(APP_ENV).androidApkUrl;

  private open: HTMLIonToastElement | null = null;
  private lastAndroidCheck = 0;
  /** Release already offered in this session: "Plus tard" means not again until the app restarts. */
  private offeredBuild = 0;

  start(): void {
    if (Capacitor.getPlatform() === 'android') {
      void this.checkAndroid();
      void App.addListener('resume', () => void this.checkAndroid());
      return;
    }
    if (!this.updates.isEnabled) return;
    this.updates.versionUpdates
      .pipe(filter((e) => e.type === 'VERSION_READY'))
      .subscribe(
        () =>
          void this.offer(
            'Nouvelle version disponible',
            'Rechargez pour en profiter. Enregistrez d’abord ce que vous êtes en train de saisir.',
            'Recharger',
            () => location.reload(),
          ),
      );
    // The cached version is broken (files evicted by the browser): only a reload repairs it.
    this.updates.unrecoverable.subscribe(() => location.reload());
    // The app stays open for days once installed.
    setInterval(() => {
      if (!document.hidden && navigator.onLine) void this.updates.checkForUpdate().catch(() => undefined);
    }, CHECK_EVERY_MS);
  }

  private async checkAndroid(): Promise<void> {
    const api = latestReleaseApi(this.apkUrl);
    if (!api || !navigator.onLine || Date.now() - this.lastAndroidCheck < ANDROID_CHECK_EVERY_MS) return;
    this.lastAndroidCheck = Date.now();
    let release: AndroidRelease | null;
    let installed: string;
    try {
      const response = await fetch(api, { headers: { Accept: 'application/vnd.github+json' } });
      if (!response.ok) return;
      release = parseRelease(await response.json(), APK_FILE);
      installed = (await App.getInfo()).build;
    } catch {
      return; // offline or GitHub unavailable: next time
    }
    if (!isNewer(release, installed) || release.build === this.offeredBuild) return;
    this.offeredBuild = release.build;
    await this.offer(
      'Nouvelle version de l’application',
      `La version ${release.label} est prête. Après le téléchargement, ouvrez le fichier pour l’installer : vos données sont conservées.`,
      'Télécharger',
      () => window.open(this.apkUrl, '_blank'),
    );
  }

  private async offer(header: string, message: string, action: string, run: () => void): Promise<void> {
    await this.open?.dismiss();
    const toast = await this.toasts.create({
      header,
      message,
      icon: 'sparkles-outline',
      position: 'top',
      layout: 'stacked',
      cssClass: 'update-toast',
      buttons: [
        { text: 'Plus tard', role: 'cancel' },
        { text: action, handler: run },
      ],
    });
    this.open = toast;
    void toast.onDidDismiss().then(() => {
      if (this.open === toast) this.open = null;
    });
    await toast.present();
  }
}
