import { Component, computed, inject, signal } from '@angular/core';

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
        text: 'Menu, « Profil et notifications », puis « Activer les notifications ».',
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
        text: 'Menu, « Profil et notifications », puis « Activer les notifications ».',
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

/** How to put the app on the home screen. Public: the link can be printed or e-mailed. */
@Component({
  selector: 'app-install',
  imports: [AuthLayoutComponent, ...IONIC],
  template: `
    <ion-content>
      <app-auth-layout>
        <div class="auth__icon"><ion-icon name="phone-portrait-outline" aria-hidden="true" /></div>
        <h1 class="auth__h1">Installer l’application</h1>

        @if (install.installed()) {
          <p class="auth__sub" role="status">L’application est déjà installée sur cet appareil.</p>
        } @else {
          <p class="auth__sub">
            Challenge s’ajoute à votre écran d’accueil, sans passer par un magasin d’applications.
          </p>

          @if (install.canPrompt()) {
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

  protected select(value: unknown): void {
    if (typeof value === 'string' && value in GUIDES) this.platform.set(value as InstallPlatform);
  }
}
