import { Component, computed, inject } from '@angular/core';
import { sendPasswordResetEmail } from 'firebase/auth';

import { AUTH } from '../../core/firebase/firebase.providers';
import { DeviceNotificationsService, type PushState } from '../../core/notifications/device-notifications.service';
import { SessionService } from '../../core/session/session.service';
import { InstallService } from '../../core/ui/install.service';
import { UiService } from '../../core/ui/ui.service';
import { APP_VERSION } from '../../core/version';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

const PUSH_LABELS: Record<PushState, string> = {
  unsupported: 'Non disponibles sur ce navigateur (installez l’application ou utilisez Chrome).',
  unconfigured: 'Notifications push non configurées pour la version web.',
  prompt: 'Non activées sur cet appareil.',
  granted: 'Activées sur cet appareil.',
  denied: 'Bloquées : autorisez-les dans les réglages du navigateur ou du téléphone.',
};

@Component({
  selector: 'app-profile',
  imports: [...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-menu-button /></ion-buttons>
        <ion-title>Profil</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>
    <ion-content>
      <div class="page page--narrow stack">
        <div class="panel">
          <div class="who">
            <app-avatar class="initials--lg" [name]="session.displayName()" />
            <div class="who__text">
              <h2 class="ion-no-margin">{{ session.displayName() }}</h2>
              <p class="muted ion-no-margin break">{{ session.email() }}</p>
            </div>
          </div>
          <div class="row profile-roles">
            @for (role of session.roles(); track role) {
              <ion-badge color="primary">{{ role | label: 'role' }}</ion-badge>
            }
            @if (session.me()?.program; as program) {
              <ion-badge color="medium">{{ program }}</ion-badge>
            }
          </div>
          <p class="muted small">Vos rôles sont gérés par la coordination du Challenge.</p>
        </div>

        <div class="panel">
          <h3>Notifications</h3>
          @if (needsInstall()) {
            <p class="small">Sur iPhone et iPad, installez d’abord l’application pour recevoir les notifications.</p>
          } @else {
            <p class="small">{{ pushLabels[device.pushState()] }}</p>
          }
          @if (!install.installed()) {
            <ion-button size="small" fill="outline" routerLink="/installer"
              ><ion-icon slot="start" name="phone-portrait-outline" />Installer l’application</ion-button
            >
          }
          @if (device.pushState() === 'prompt') {
            <ion-button size="small" (click)="device.enablePush()"
              ><ion-icon slot="start" name="notifications-outline" />Activer les notifications</ion-button
            >
          }
          @if (device.native) {
            <ion-item lines="none" class="ion-no-padding">
              <ion-toggle
                [checked]="device.remindersEnabled()"
                (ionChange)="device.setRemindersEnabled($event.detail.checked)"
              >
                Rappels avant mes activités
              </ion-toggle>
            </ion-item>
            <p class="muted small">Délais de rappel fixés par la coordination : {{ offsets() }}.</p>
            @if (device.pushState() === 'granted' && device.remindersEnabled() && !device.exactReminders()) {
              <p class="muted small">
                Android peut retarder un rappel d’une heure au plus, pour économiser la batterie.
              </p>
              <ion-button size="small" fill="outline" (click)="device.askExactReminders()"
                ><ion-icon slot="start" name="time-outline" />Recevoir à l’heure exacte</ion-button
              >
            }
          } @else {
            <p class="muted small">Sur le web, les rappels arrivent par notification push et par e-mail.</p>
          }
          <p class="muted small">Toutes les notifications restent consultables dans l’onglet Notifications.</p>
        </div>

        <div class="panel">
          <h3>Sécurité</h3>
          @if (!hasPassword()) {
            <p class="small">Vous vous connectez avec Google : aucun mot de passe à gérer ici.</p>
          }
          <div class="row">
            @if (hasPassword()) {
              <ion-button fill="outline" (click)="resetPassword()"
                ><ion-icon slot="start" name="key-outline" />Changer mon mot de passe</ion-button
              >
            }
            <ion-button fill="outline" color="danger" (click)="signOut()"
              ><ion-icon slot="start" name="log-out-outline" />Se déconnecter</ion-button
            >
          </div>
        </div>
        <p class="muted small ion-text-center">Version {{ version }}</p>
      </div>
    </ion-content>
  `,
})
export class ProfilePage {
  protected readonly session = inject(SessionService);
  protected readonly device = inject(DeviceNotificationsService);
  private readonly auth = inject(AUTH);
  private readonly ui = inject(UiService);
  protected readonly install = inject(InstallService);
  protected readonly pushLabels = PUSH_LABELS;
  protected readonly version = APP_VERSION;

  /** iPhones offer web push to the installed app only. */
  protected readonly needsInstall = computed(
    () => this.install.platform === 'ios' && !this.install.installed() && this.device.pushState() === 'unsupported',
  );

  /** Accounts that only use Google have no password to change. */
  protected readonly hasPassword = computed(
    () => this.session.user()?.providerData.some((p) => p.providerId === 'password') ?? false,
  );

  protected offsets(): string {
    const list = this.session.edition()?.reminderOffsetsMinutes ?? [];
    if (list.length === 0) return 'aucun';
    return list.map((m) => (m % 1440 === 0 ? `${m / 1440} j` : m % 60 === 0 ? `${m / 60} h` : `${m} min`)).join(', ');
  }

  protected async resetPassword(): Promise<void> {
    const email = this.session.email();
    if (!email) return;
    await this.ui.busy(() => sendPasswordResetEmail(this.auth, email), { success: `Lien envoyé à ${email}.` });
  }

  protected async signOut(): Promise<void> {
    if (await this.ui.confirm({ header: 'Se déconnecter ?', confirmText: 'Déconnexion' })) await this.session.signOut();
  }
}
