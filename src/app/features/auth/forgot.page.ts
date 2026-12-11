import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { sendPasswordResetEmail } from 'firebase/auth';

import { AUTH } from '../../core/firebase/firebase.providers';
import { errorMessage } from '../../core/i18n/fr';
import { IONIC } from '../../shared/ionic';

@Component({
  selector: 'app-forgot',
  imports: [FormsModule, ...IONIC],
  template: `
    <ion-content>
      <div class="auth-card">
        <div class="auth-logo">CE</div>
        <h1>Mot de passe oublié</h1>
        <p class="muted">Saisissez votre adresse : vous recevrez un lien pour choisir un nouveau mot de passe.</p>
        @if (sent()) {
          <div class="callout callout--success">
            Si un compte existe pour {{ email() }}, un e-mail vient d’être envoyé. Pensez à vérifier les indésirables.
          </div>
        } @else {
          <form (ngSubmit)="submit()">
            <ion-list lines="full">
              <ion-item>
                <ion-input
                  label="Adresse e-mail"
                  labelPlacement="stacked"
                  type="email"
                  name="email"
                  inputmode="email"
                  required
                  [(ngModel)]="email"
                />
              </ion-item>
            </ion-list>
            @if (error()) {
              <div class="callout callout--danger">{{ error() }}</div>
            }
            <ion-button expand="block" type="submit" class="ion-margin-top" [disabled]="pending() || !email().trim()"
              >Envoyer le lien</ion-button
            >
          </form>
        }
        <ion-button fill="clear" expand="block" routerLink="/auth/login">Retour à la connexion</ion-button>
      </div>
    </ion-content>
  `,
})
export class ForgotPage {
  private readonly auth = inject(AUTH);
  protected readonly email = signal('');
  protected readonly pending = signal(false);
  protected readonly sent = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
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
