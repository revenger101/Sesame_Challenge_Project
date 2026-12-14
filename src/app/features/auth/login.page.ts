import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { signInWithEmailAndPassword } from 'firebase/auth';

import { AUTH } from '../../core/firebase/firebase.providers';
import { errorMessage } from '../../core/i18n/fr';
import { InstallService } from '../../core/ui/install.service';
import { IONIC } from '../../shared/ionic';

import { AuthLayoutComponent } from './auth-layout.component';
import { GoogleButtonComponent } from './google-button.component';

@Component({
  selector: 'app-login',
  imports: [FormsModule, AuthLayoutComponent, GoogleButtonComponent, ...IONIC],
  template: `
    <ion-content>
      <app-auth-layout>
        <h1 class="auth__h1">Connexion</h1>
        <p class="auth__sub">Avec votre adresse institutionnelle SESAME.</p>

        <app-google-button divider="ou avec un mot de passe" />

        <form class="auth__form" (ngSubmit)="submit()" #f="ngForm">
          <ion-input
            fill="outline"
            label="Adresse e-mail"
            labelPlacement="stacked"
            type="email"
            name="email"
            autocomplete="email"
            inputmode="email"
            required
            [(ngModel)]="email"
          >
            <ion-icon slot="start" name="mail-outline" aria-hidden="true" />
          </ion-input>
          <ion-input
            fill="outline"
            label="Mot de passe"
            labelPlacement="stacked"
            type="password"
            name="password"
            autocomplete="current-password"
            required
            [(ngModel)]="password"
          >
            <ion-icon slot="start" name="lock-closed-outline" aria-hidden="true" />
            <ion-input-password-toggle slot="end" />
          </ion-input>
          <div class="auth__row-end">
            <a class="link" routerLink="/auth/forgot">Mot de passe oublié ?</a>
          </div>

          @if (error()) {
            <div class="callout callout--danger" role="alert">{{ error() }}</div>
          }

          <ion-button expand="block" size="large" type="submit" [disabled]="pending() || !f.valid">
            @if (pending()) {
              <ion-spinner name="crescent" />
            } @else {
              Se connecter
            }
          </ion-button>
        </form>

        <div class="divider">Première visite ?</div>
        <ion-button expand="block" size="large" fill="outline" routerLink="/auth/register">Créer mon compte</ion-button>
        <p class="auth__note">
          Utilisez l’adresse transmise par la coordination : vos rôles et votre équipe apparaîtront automatiquement.
        </p>
        @if (!install.installed()) {
          <p class="auth__note">
            <a class="link" routerLink="/installer">Installer l’application sur mon téléphone</a>
          </p>
        }
      </app-auth-layout>
    </ion-content>
  `,
})
export class LoginPage {
  private readonly auth = inject(AUTH);
  protected readonly install = inject(InstallService);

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
