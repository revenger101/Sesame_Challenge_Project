import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { signInWithEmailAndPassword } from 'firebase/auth';

import { AUTH } from '../../core/firebase/firebase.providers';
import { errorMessage } from '../../core/i18n/fr';
import { IONIC } from '../../shared/ionic';

@Component({
  selector: 'app-login',
  imports: [FormsModule, ...IONIC],
  template: `
    <ion-content>
      <div class="auth-card">
        <div class="auth-logo">CE</div>
        <h1>Challenge d’Entreprendre</h1>
        <p class="muted">Université SESAME — connectez-vous avec votre adresse institutionnelle.</p>

        <form (ngSubmit)="submit()" #f="ngForm">
          <ion-list lines="full">
            <ion-item>
              <ion-input
                label="Adresse e-mail"
                labelPlacement="stacked"
                type="email"
                name="email"
                autocomplete="email"
                inputmode="email"
                required
                [(ngModel)]="email"
              />
            </ion-item>
            <ion-item>
              <ion-input
                label="Mot de passe"
                labelPlacement="stacked"
                type="password"
                name="password"
                autocomplete="current-password"
                required
                [(ngModel)]="password"
              >
                <ion-input-password-toggle slot="end" />
              </ion-input>
            </ion-item>
          </ion-list>

          @if (error()) {
            <div class="callout callout--danger">{{ error() }}</div>
          }

          <ion-button expand="block" type="submit" class="ion-margin-top" [disabled]="pending() || !f.valid">
            @if (pending()) {
              <ion-spinner name="crescent" />
            } @else {
              Se connecter
            }
          </ion-button>
        </form>

        <div class="row row--between ion-margin-top">
          <ion-button fill="clear" size="small" routerLink="/auth/forgot">Mot de passe oublié ?</ion-button>
          <ion-button fill="clear" size="small" routerLink="/auth/register">Créer mon compte</ion-button>
        </div>
        <p class="muted small">
          Première connexion ? Créez votre compte avec l’adresse transmise par la coordination : vos rôles et votre
          équipe apparaîtront automatiquement.
        </p>
      </div>
    </ion-content>
  `,
})
export class LoginPage {
  private readonly auth = inject(AUTH);

  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
    this.pending.set(true);
    this.error.set(null);
    try {
      // The session service reacts to the sign-in and the app navigates.
      await signInWithEmailAndPassword(this.auth, this.email().trim().toLowerCase(), this.password());
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.pending.set(false);
    }
  }
}
