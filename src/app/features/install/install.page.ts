import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';

import { APP_ENV } from '../../core/firebase/firebase.providers';
import { InstallService, type InstallPlatform } from '../../core/ui/install.service';
import { IONIC } from '../../shared/ionic';
import { AuthLayoutComponent } from '../auth/auth-layout.component';

interface Guide {
  label: string;
  intro: string;
  steps: readonly { title: string; text: string }[];
}

const GUIDES: Record<InstallPlatform, Guide> = {
  ios: {
    label: 'iPhone',
    intro: 'À faire avec Safari. Sur iPhone, les notifications n’arrivent que dans l’application installée.',
    steps: [
      {
        title: 'Touchez le bouton Partager',
        text: 'Le carré avec une flèche vers le haut. S’il n’est pas visible, touchez d’abord « ••• ».',
      },
      {
        title: 'Choisissez « Sur l’écran d’accueil »',
        text: 'Faites défiler la liste si besoin, puis touchez « Ajouter ».',
      },
      {
        title: 'Ouvrez l’icône Challenge et connectez-vous',
        text: 'La connexion faite dans Safari n’est pas reprise par l’application installée.',
      },
      {
        title: 'Activez les notifications',
        text: 'Touchez votre avatar en haut à droite pour ouvrir « Moi », puis « Activer » à côté de « Notifications ».',
      },
    ],
  },
  android: {
    label: 'Android',
    intro: 'À faire avec Chrome. Dans un autre navigateur, le nom des menus peut changer.',
    steps: [
      { title: 'Ouvrez le menu de Chrome', text: 'Les trois points, en haut à droite.' },
      {
        title: 'Choisissez « Ajouter à l’écran d’accueil »',
        text: 'Selon la version, le menu affiche « Installer l’application ». Confirmez avec « Installer ».',
      },
      {
        title: 'Ouvrez l’icône Challenge',
        text: 'Elle se trouve sur l’écran d’accueil ou dans la liste des applications.',
      },
      {
        title: 'Activez les notifications',
        text: 'Touchez votre avatar en haut à droite pour ouvrir « Moi », puis « Activer » à côté de « Notifications ».',
      },
    ],
  },
  desktop: {
    label: 'Ordinateur',
    intro: 'Avec Chrome ou Edge. L’application s’ouvre ensuite dans sa propre fenêtre.',
    steps: [
      {
        title: 'Cliquez sur l’icône d’installation',
        text: 'Elle apparaît à droite de la barre d’adresse. Sinon, cherchez « Installer » dans le menu du navigateur.',
      },
      { title: 'Confirmez avec « Installer »', text: 'Un raccourci Challenge est ajouté à l’ordinateur.' },
    ],
  },
};

const APK_STEPS: Guide['steps'] = [
  {
    title: 'Confirmez le téléchargement',
    text: 'Chrome peut prévenir que ce type de fichier est risqué : touchez « Télécharger quand même ».',
  },
  {
    title: 'Ouvrez le fichier challenge-sesame.apk',
    text: 'Depuis la notification de téléchargement ou l’application Fichiers.',
  },
  {
    title: 'Autorisez l’installation',
    text: 'La première fois, Android demande d’autoriser Chrome à installer des applications. Puis « Installer ».',
  },
];

/** How to put the app on the home screen. Public: the link can be printed or e-mailed. */
@Component({
  selector: 'app-install',
  imports: [AuthLayoutComponent, NgTemplateOutlet, ...IONIC],
  template: `
    <ion-content>
      <app-auth-layout>
        <div class="auth__icon"><ion-icon name="phone-portrait-outline" aria-hidden="true" /></div>
        <h1 class="auth__h1">Installer l’application</h1>

        @if (install.installed()) {
          <p class="auth__sub" role="status">L’application est déjà installée sur cet appareil.</p>
          @if (showApk()) {
            <ng-container [ngTemplateOutlet]="apk" />
          }
        } @else {
          <p class="auth__sub">
            Challenge s’ajoute à votre écran d’accueil, sans passer par un magasin d’applications.
          </p>

          @if (install.canPrompt() && !showApk()) {
            <ion-button expand="block" size="large" (click)="install.prompt()">
              <ion-icon slot="start" name="download-outline" aria-hidden="true" />
              Installer maintenant
            </ion-button>
            <div class="divider">Ou à la main</div>
          }

          <ion-segment
            class="install__devices"
            [value]="platform()"
            (ionChange)="select($event.detail.value)"
            aria-label="Type d’appareil"
          >
            @for (p of platforms; track p) {
              <ion-segment-button [value]="p">
                <ion-label>{{ guides[p].label }}</ion-label>
              </ion-segment-button>
            }
          </ion-segment>

          @if (showApk()) {
            <ng-container [ngTemplateOutlet]="apk" />
            <h2 class="divider">Ou sans téléchargement</h2>
            @if (install.canPrompt()) {
              <ion-button expand="block" fill="outline" (click)="install.prompt()">
                <ion-icon slot="start" name="add-outline" aria-hidden="true" />
                Ajouter à l’écran d’accueil
              </ion-button>
            }
          }

          <p class="install__intro">{{ guide().intro }}</p>
          <ol class="install__steps">
            @for (step of guide().steps; track step.title) {
              <li>
                <strong>{{ step.title }}</strong>
                <span>{{ step.text }}</span>
              </li>
            }
          </ol>
        }

        <ng-template #apk>
          <section class="install__apk" aria-labelledby="apk-title">
            <span class="install__badge">Recommandé</span>
            <h2 class="install__apk-title" id="apk-title">
              <ion-icon name="logo-android" aria-hidden="true" />
              Application Android
            </h2>
            <ul class="install__perks">
              @for (perk of apkPerks; track perk) {
                <li><ion-icon name="checkmark-circle" aria-hidden="true" />{{ perk }}</li>
              }
            </ul>
            <ion-button expand="block" size="large" [href]="apkUrl" download="challenge-sesame.apk">
              <ion-icon slot="start" name="download-outline" aria-hidden="true" />
              Télécharger pour Android
            </ion-button>
            <ol class="install__steps">
              @for (step of apkSteps; track step.title) {
                <li>
                  <strong>{{ step.title }}</strong>
                  <span>{{ step.text }}</span>
                </li>
              }
            </ol>
            <p class="install__note">
              Les mises à jour ne sont pas automatiques : téléchargez à nouveau le fichier quand une nouvelle version
              est annoncée. Elle s’installe par-dessus l’ancienne.
            </p>
          </section>
        </ng-template>

        <div class="auth__actions">
          <ion-button expand="block" fill="clear" routerLink="/app/home">
            <ion-icon slot="start" name="arrow-back-outline" aria-hidden="true" />
            Retour à l’application
          </ion-button>
        </div>
      </app-auth-layout>
    </ion-content>
  `,
})
export class InstallPage {
  protected readonly install = inject(InstallService);
  protected readonly guides = GUIDES;
  protected readonly platforms: readonly InstallPlatform[] = ['ios', 'android', 'desktop'];
  protected readonly platform = signal<InstallPlatform>(this.install.platform);
  protected readonly guide = computed(() => GUIDES[this.platform()]);

  protected readonly apkUrl = inject(APP_ENV).androidApkUrl;
  protected readonly apkSteps = APK_STEPS;
  protected readonly apkPerks = [
    'Rappel de chaque activité à l’avance, même application fermée',
    'Connexion avec les comptes Google du téléphone',
    'Exports PDF et Excel à partager en un geste',
  ];
  /** Put first on Android, or with the Android guide open; never inside the Android app itself. */
  protected readonly showApk = computed(
    () =>
      !!this.apkUrl &&
      !Capacitor.isNativePlatform() &&
      (this.install.installed() ? this.install.platform === 'android' : this.platform() === 'android'),
  );

  protected select(value: unknown): void {
    if (typeof value === 'string' && value in GUIDES) this.platform.set(value as InstallPlatform);
  }
}
