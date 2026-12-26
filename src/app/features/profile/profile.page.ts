import { Component, computed, inject } from '@angular/core';
import { sendPasswordResetEmail } from 'firebase/auth';

import { AUTH } from '../../core/firebase/firebase.providers';
import { DeviceNotificationsService, type PushState } from '../../core/notifications/device-notifications.service';
import { SessionService } from '../../core/session/session.service';
import { InstallService } from '../../core/ui/install.service';
import { ThemeService, type ThemeChoice } from '../../core/ui/theme.service';
import { UiService } from '../../core/ui/ui.service';
import { APP_VERSION } from '../../core/version';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';
import { NavService } from '../shell/nav.service';

const PUSH_LABELS: Record<PushState, string> = {
  unsupported: 'Pas disponibles sur ce navigateur : installez l’application ou utilisez Chrome.',
  unconfigured: 'Pas encore disponibles sur la version web.',
  prompt: 'Pas encore activées sur cet appareil.',
  granted: 'Activées sur cet appareil.',
  denied: 'Bloquées : autorisez-les dans les réglages du téléphone ou du navigateur.',
};

/**
 * « Moi », opened from the avatar of the page headers: who is signed in, the
 * pages without a phone tab, notifications, appearance, help and sign-out. It replaces
 * the ☰ menu on a phone; on a computer the side menu links here too.
 */
@Component({
  selector: 'app-profile',
  imports: [...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button [defaultHref]="nav.start()" text="" aria-label="Retour"
        /></ion-buttons>
        <ion-title>Moi</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>
    <ion-content>
      <div class="page page--narrow">
        <div class="ds-hero">
          <app-avatar [name]="session.displayName() || '?'" />
          <h2>{{ session.displayName() }}</h2>
          <p class="muted small ion-no-margin break">{{ session.email() }}</p>
          <div class="ds-hero__badges">
            @for (role of session.roles(); track role) {
              <ion-badge color="primary">{{ role | label: 'role' }}</ion-badge>
            }
            @if (session.me()?.program; as program) {
              <ion-badge color="medium">{{ program }}</ion-badge>
            }
          </div>
          <p class="muted small">Vos rôles sont gérés par la coordination du Challenge.</p>
        </div>

        @if (nav.overflow().length > 0) {
          <h2 class="ds-sec">Mes pages</h2>
          <div class="ds-list">
            @for (item of nav.overflow(); track item.url) {
              <a class="ds-row" [routerLink]="item.url">
                <span class="ds-row__icon"><ion-icon [name]="item.icon" aria-hidden="true" /></span>
                <span class="ds-row__main ds-row__title">{{ item.label }}</span>
                <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
              </a>
            }
          </div>
        }

        <h2 class="ds-sec">Notifications</h2>
        <div class="ds-list">
          <div class="ds-row">
            <span class="ds-row__icon"><ion-icon name="notifications-outline" aria-hidden="true" /></span>
            <span class="ds-row__main">
              <span class="ds-row__title">Notifications</span>
              <span class="ds-row__sub">{{
                needsInstall()
                  ? 'Sur iPhone et iPad, installez d’abord l’application pour les recevoir.'
                  : pushLabels[device.pushState()]
              }}</span>
            </span>
            @if (device.pushState() === 'prompt') {
              <ion-button size="small" (click)="device.enablePush()">Activer</ion-button>
            }
          </div>
          @if (device.native) {
            <div class="ds-row">
              <span class="ds-row__icon"><ion-icon name="time-outline" aria-hidden="true" /></span>
              <ion-toggle
                justify="space-between"
                [checked]="device.remindersEnabled()"
                (ionChange)="device.setRemindersEnabled($event.detail.checked)"
              >
                <span class="ds-row__title">Rappels avant mes activités</span>
                <span class="ds-row__sub">{{ offsets() }}</span>
              </ion-toggle>
            </div>
            @if (device.pushState() === 'granted' && device.remindersEnabled() && !device.exactReminders()) {
              <button type="button" class="ds-row" (click)="device.askExactReminders()">
                <span class="ds-row__icon"><ion-icon name="hourglass-outline" aria-hidden="true" /></span>
                <span class="ds-row__main">
                  <span class="ds-row__title">Recevoir les rappels à l’heure exacte</span>
                  <span class="ds-row__sub">Sinon, Android peut les retarder d’une heure au plus.</span>
                </span>
                <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
              </button>
            }
          } @else {
            <div class="ds-row">
              <span class="ds-row__icon"><ion-icon name="mail-outline" aria-hidden="true" /></span>
              <span class="ds-row__main">
                <span class="ds-row__title">Rappels avant mes activités</span>
                <span class="ds-row__sub">Par notification et par e-mail · {{ offsets() }}</span>
              </span>
            </div>
          }
        </div>

        <h2 class="ds-sec">Application</h2>
        <div class="ds-list">
          <div class="ds-row ds-row--stack">
            <span class="ds-row__icon"><ion-icon name="contrast-outline" aria-hidden="true" /></span>
            <span class="ds-row__main">
              <span class="ds-row__title" id="theme-label">Apparence</span>
              <span class="ds-row__sub">« Automatique » suit le réglage du téléphone.</span>
              <span class="ds-seg ds-seg--inline" role="radiogroup" aria-labelledby="theme-label">
                @for (option of themes; track option.value) {
                  <button
                    type="button"
                    role="radio"
                    [attr.aria-checked]="theme.choice() === option.value"
                    [attr.aria-selected]="theme.choice() === option.value"
                    (click)="theme.set(option.value)"
                  >
                    {{ option.label }}
                  </button>
                }
              </span>
            </span>
          </div>
          <a class="ds-row" routerLink="/aide">
            <span class="ds-row__icon"><ion-icon name="help-circle-outline" aria-hidden="true" /></span>
            <span class="ds-row__main ds-row__title">Aide et guides</span>
            <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
          </a>
          @if (!install.installed()) {
            <a class="ds-row" routerLink="/installer">
              <span class="ds-row__icon"><ion-icon name="phone-portrait-outline" aria-hidden="true" /></span>
              <span class="ds-row__main ds-row__title">Installer l’application</span>
              <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
            </a>
          }
          @if (hasPassword()) {
            <button type="button" class="ds-row" (click)="resetPassword()">
              <span class="ds-row__icon"><ion-icon name="key-outline" aria-hidden="true" /></span>
              <span class="ds-row__main">
                <span class="ds-row__title">Changer mon mot de passe</span>
                <span class="ds-row__sub">Un lien vous est envoyé par e-mail.</span>
              </span>
              <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
            </button>
          } @else {
            <div class="ds-row">
              <span class="ds-row__icon"><ion-icon name="key-outline" aria-hidden="true" /></span>
              <span class="ds-row__main">
                <span class="ds-row__title">Connexion avec Google</span>
                <span class="ds-row__sub">Aucun mot de passe à gérer ici.</span>
              </span>
            </div>
          }
          <a class="ds-row" routerLink="/confidentialite">
            <span class="ds-row__icon"><ion-icon name="shield-checkmark-outline" aria-hidden="true" /></span>
            <span class="ds-row__main ds-row__title">Confidentialité</span>
            <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
          </a>
        </div>

        <div class="ds-list ds-list--apart">
          <button type="button" class="ds-row ds-row--danger" (click)="signOut()">
            <ion-icon name="log-out-outline" aria-hidden="true" />Se déconnecter
          </button>
        </div>
        <p class="ds-foot">Version {{ version }} · Université SESAME</p>
      </div>
    </ion-content>
  `,
})
export class ProfilePage {
  protected readonly session = inject(SessionService);
  protected readonly nav = inject(NavService);
  protected readonly device = inject(DeviceNotificationsService);
  private readonly auth = inject(AUTH);
  private readonly ui = inject(UiService);
  protected readonly install = inject(InstallService);
  protected readonly theme = inject(ThemeService);
  protected readonly themes: { value: ThemeChoice; label: string }[] = [
    { value: 'system', label: 'Automatique' },
    { value: 'light', label: 'Clair' },
    { value: 'dark', label: 'Sombre' },
  ];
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
    if (list.length === 0) return 'aucun rappel prévu';
    return (
      list.map((m) => (m % 1440 === 0 ? `${m / 1440} j` : m % 60 === 0 ? `${m / 60} h` : `${m} min`)).join(', ') +
      ' avant'
    );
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
