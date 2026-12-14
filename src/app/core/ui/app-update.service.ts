import { inject, Injectable } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { ToastController } from '@ionic/angular';
import { filter } from 'rxjs';

const CHECK_EVERY_MS = 60 * 60_000;

/**
 * New versions of the web app. The service worker downloads them in the
 * background but a page already open keeps running the old one: offer to reload
 * (never force it, someone may be grading).
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly updates = inject(SwUpdate);
  private readonly toasts = inject(ToastController);

  start(): void {
    if (!this.updates.isEnabled) return;
    this.updates.versionUpdates.pipe(filter((e) => e.type === 'VERSION_READY')).subscribe(() => void this.offer());
    // The cached version is broken (files evicted by the browser): only a reload repairs it.
    this.updates.unrecoverable.subscribe(() => location.reload());
    // The app stays open for days once installed.
    setInterval(() => {
      if (!document.hidden && navigator.onLine) void this.updates.checkForUpdate().catch(() => undefined);
    }, CHECK_EVERY_MS);
  }

  private async offer(): Promise<void> {
    const toast = await this.toasts.create({
      message: 'Une nouvelle version de l’application est disponible.',
      position: 'top',
      color: 'primary',
      buttons: [
        { text: 'Plus tard', role: 'cancel' },
        { text: 'Mettre à jour', handler: () => location.reload() },
      ],
    });
    await toast.present();
  }
}
