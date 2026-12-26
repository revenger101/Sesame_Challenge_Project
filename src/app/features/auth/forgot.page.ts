import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { sendPasswordResetEmail } from 'firebase/auth';

import { AUTH } from '../../core/firebase/firebase.providers';
import { errorMessage } from '../../core/i18n/fr';
import { IONIC } from '../../shared/ionic';

import { AuthLayoutComponent } from './auth-layout.component';

@Component({
  selector: 'app-forgot',
  imports: [FormsModule, AuthLayoutComponent, ...IONIC],
  template: `
    <ion-content>
      <app-auth-layout>
        <div class="auth__icon"><ion-icon name="key-outline" aria-hidden="true" /></div>
        <h1 class="auth__h1">Mot de passe oublié</h1>
        <p class="auth__sub">Saisissez votre adresse : vous recevrez un lien pour choisir un nouveau mot de passe.</p>
        @if (sent()) {
          <div class="auth__done" role="status">
            <ion-icon name="checkmark-circle" aria-hidden="true" />
            <div>
              <strong>Lien envoyé</strong>
              <p>
                S’il existe un compte pour <span class="break">{{ email() }}</span>, l’e-mail arrive dans quelques
                minutes. Pensez aux courriers indésirables.
              </p>
            </div>
          </div>
        } @else {
          <form class="auth__form" (ngSubmit)="submit()">
            <ion-input
              fill="outline"
              label="Adresse e-mail SESAME"
              labelPlacement="stacked"
              type="email"
              name="email"
              autocomplete="email"
              inputmode="email"
              errorText="Saisissez votre adresse e-mail."
              [class.ion-touched]="tried()"
              [class.ion-invalid]="tried() && !email().trim()"
              [(ngModel)]="email"
            >
              <ion-icon slot="start" name="mail-outline" aria-hidden="true" />
            </ion-input>
            @if (error()) {
              <div class="callout callout--danger" role="alert">{{ error() }}</div>
            }
            <ion-button expand="block" size="large" type="submit" [disabled]="pending()">Envoyer le lien</ion-button>
          </form>
        }
        <div class="auth__actions">
          <ion-button fill="clear" expand="block" routerLink="/auth/login">
            <ion-icon slot="start" name="arrow-back-outline" aria-hidden="true" />
            Retour à la connexion
          </ion-button>
        </div>
      </app-auth-layout>
    </ion-content>
  `,
})
export class ForgotPage {
  private readonly auth = inject(AUTH);
  /** Typed on the sign-in page: no need to type it twice. */
  protected readonly email = signal(inject(ActivatedRoute).snapshot.queryParamMap.get('email') ?? '');
  protected readonly tried = signal(false);
  protected readonly pending = signal(false);
  protected readonly sent = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
    this.tried.set(true);
    if (!this.email().trim()) return;
    this.pending.set(true);
    this.error.set(null);
    try {
      await sendPasswordResetEmail(this.auth, this.email().trim().toLowerCase());
      this.sent.set(true);
    } catch (err) {
      // Do not reveal whether an account exists.
      if ((err as { code?: string }).code === 'auth/user-not-found') this.sent.set(true);
      else this.error.set(errorMessage(err));
    } finally {
      this.pending.set(false);
    }
  }
}
