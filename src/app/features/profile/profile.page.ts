import { Component, inject } from '@angular/core';
import { sendPasswordResetEmail } from 'firebase/auth';

import { AUTH } from '../../core/firebase/firebase.providers';
import { DeviceNotificationsService, type PushState } from '../../core/notifications/device-notifications.service';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';

const PUSH_LABELS: Record<PushState, string> = {
  unsupported: 'Non disponibles sur ce navigateur (installez l’application ou utilisez Chrome).',
  unconfigured: 'Notifications push non configurées pour la version web.',
  prompt: 'Non activées sur cet appareil.',
  granted: 'Activées sur cet appareil.',
  denied: 'Bloquées : autorisez-les dans les réglages du navigateur ou du téléphone.',
};

@Component({
  selector: 'app-profile',
  imports: [...IONIC, ...SHARED_PIPES, StatusBannerComponent],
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
          <h3>{{ session.displayName() }}</h3>
          <p class="muted ion-no-margin">{{ session.email() }}</p>
          @if (session.me(); as me) {
            <p class="small">
              Formation : {{ me.program || '—' }}
              @if (me.teamId) {
                · membre d’une équipe
              }
            </p>
          }
          <div class="row">
            @for (role of session.roles(); track role) {
              <ion-chip color="primary">{{ role | label: 'role' }}</ion-chip>
            }
          </div>
          <p class="muted small">Vos rôles sont gérés par la coordination du Challenge.</p>
        </div>

        <div class="panel">
          <h3>Notifications</h3>
          <p class="small">{{ pushLabels[device.pushState()] }}</p>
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
          } @else {
            <p class="muted small">Sur le web, les rappels arrivent par notification push et par e-mail.</p>
          }
          <p class="muted small">Toutes les notifications restent consultables dans l’onglet Notifications.</p>
        </div>

        <div class="panel">
          <h3>Sécurité</h3>
          <ion-button size="small" fill="outline" (click)="resetPassword()"
            ><ion-icon slot="start" name="key-outline" />Changer mon mot de passe</ion-button
          >
          <ion-button size="small" fill="outline" color="danger" (click)="signOut()"
            ><ion-icon slot="start" name="log-out-outline" />Se déconnecter</ion-button
          >
        </div>
      </div>
    </ion-content>
  `,
})
export class ProfilePage {
  protected readonly session = inject(SessionService);
  protected readonly device = inject(DeviceNotificationsService);
  private readonly auth = inject(AUTH);
  private readonly ui = inject(UiService);
  protected readonly pushLabels = PUSH_LABELS;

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
