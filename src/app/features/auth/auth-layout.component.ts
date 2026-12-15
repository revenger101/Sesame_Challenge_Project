import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';

import { AppVersionService } from '../../core/ui/app-version.service';

/**
 * Frame of the sign-in screens: SESAME brand panel beside the form on wide
 * screens, a navy band above a card on phones. Pages project their content.
 */
@Component({
  selector: 'app-auth-layout',
  imports: [IonIcon, RouterLink],
  host: { class: 'auth' },
  template: `
    <aside class="auth__brand">
      <img class="auth__mark" src="assets/brand/sesame-symbol-white.svg" alt="" />
      <img class="auth__lockup" src="assets/brand/sesame-lockup-white.svg" alt="SESAME" width="115" height="48" />
      <div class="auth__pitch">
        <p class="auth__eyebrow">Université SESAME · Projet PDS</p>
        <h2 class="auth__title">Challenge <em>d’Entreprendre</em></h2>
        <p class="auth__lead">Formez votre équipe, rencontrez les experts et présentez votre projet devant le jury.</p>
        <ul class="auth__points">
          @for (point of points; track point) {
            <li><ion-icon name="checkmark-circle" aria-hidden="true" />{{ point }}</li>
          }
        </ul>
      </div>
      <p class="auth__brand-foot">© Université SESAME</p>
    </aside>

    <div class="auth__main">
      <div class="auth__band">
        <img src="assets/brand/sesame-lockup-white.svg" alt="SESAME" width="86" height="36" />
        <p>Challenge <em>d’Entreprendre</em></p>
      </div>
      <div class="auth__panel">
        <ng-content />
      </div>
      <p class="auth__legal">
        Réservé aux étudiants et intervenants inscrits au Challenge.
        <a routerLink="/aide">Aide</a> ·
        <a routerLink="/confidentialite">Confidentialité</a>
        @if (version.label(); as label) {
          <span class="auth__version">{{ label }}</span>
        }
      </p>
    </div>
  `,
})
export class AuthLayoutComponent {
  protected readonly version = inject(AppVersionService);
  protected readonly points = [
    'Équipes et invitations en temps réel',
    'Rendez-vous avec les experts en un clic',
    'Ateliers, présences et évaluations au même endroit',
  ];
}
