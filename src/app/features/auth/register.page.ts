import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { createUserWithEmailAndPassword, sendEmailVerification } from 'firebase/auth';

import { APP_ENV, AUTH } from '../../core/firebase/firebase.providers';
import { errorMessage } from '../../core/i18n/fr';
import { isValidEmail } from '../../domain/roster-import';
import { IONIC } from '../../shared/ionic';

import { AuthLayoutComponent } from './auth-layout.component';
import { GoogleButtonComponent } from './google-button.component';
import { MIN_PASSWORD } from './password';

@Component({
  selector: 'app-register',
  imports: [FormsModule, AuthLayoutComponent, GoogleButtonComponent, ...IONIC],
  template: `
    <ion-content>
      <app-auth-layout>
        <h1 class="auth__h1">Créer mon compte</h1>
        <p class="auth__sub">
          Utilisez l’adresse inscrite par la coordination<span class="nowrap">{{ domainHint }}</span
          >. Avec Google, il n’y a ni mot de passe à choisir ni adresse à vérifier.
        </p>

        <app-google-button divider="ou avec un mot de passe" />

        <form class="auth__form" (ngSubmit)="submit()">
          <ion-input
            fill="outline"
            label="Adresse e-mail SESAME"
            labelPlacement="stacked"
            type="email"
            name="email"
            autocomplete="email"
            inputmode="email"
            [errorText]="emailError() ?? ''"
            [class.ion-touched]="tried()"
            [class.ion-invalid]="tried() && !!emailError()"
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
            autocomplete="new-password"
            [class.ion-touched]="tried()"
            [class.ion-invalid]="tried() && !passwordOk()"
            [(ngModel)]="password"
          >
            <ion-icon slot="start" name="lock-closed-outline" aria-hidden="true" />
            <ion-input-password-toggle slot="end" />
          </ion-input>
          <p
            class="auth__check"
            [class.auth__check--ok]="passwordOk()"
            [class.auth__check--bad]="tried() && !passwordOk()"
          >
            <ion-icon [name]="passwordOk() ? 'checkmark-circle' : 'ellipse-outline'" aria-hidden="true" />
            {{ minPassword }} caractères minimum
          </p>

          @if (domainWarning()) {
            <div class="callout callout--warning">
              Cette adresse n’est pas une adresse &#64;{{ domain }}. Elle ne fonctionnera que si la coordination l’a
              inscrite.
            </div>
          }
          @if (error()) {
            <div class="callout callout--danger" role="alert">{{ error() }}</div>
          }

          <ion-button expand="block" size="large" type="submit" [disabled]="pending()">
            @if (pending()) {
              <ion-spinner name="crescent" />
            } @else {
              Créer mon compte
            }
          </ion-button>
        </form>

        <div class="divider">Déjà inscrit ?</div>
        <ion-button expand="block" size="large" fill="outline" routerLink="/auth/login">J’ai déjà un compte</ion-button>
      </app-auth-layout>
    </ion-content>
  `,
})
export class RegisterPage {
  private readonly auth = inject(AUTH);
  protected readonly domain = inject(APP_ENV).institutionalDomain;
  protected readonly domainHint = this.domain ? ` (…@${this.domain})` : '';
  protected readonly minPassword = MIN_PASSWORD;

  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly tried = signal(false);
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly normalized = computed(() => this.email().trim().toLowerCase());

  protected readonly domainWarning = computed(() => {
    const email = this.normalized();
    return !!this.domain && isValidEmail(email) && !email.endsWith('@' + this.domain);
  });

  protected readonly emailError = computed(() => {
    const email = this.normalized();
    if (!email) return 'Saisissez votre adresse e-mail.';
    return isValidEmail(email) ? null : 'Cette adresse e-mail est incomplète.';
  });

  /** One field with the eye to show it: no confirmation field to type twice. */
  protected readonly passwordOk = computed(() => this.password().length >= MIN_PASSWORD);

  protected async submit(): Promise<void> {
    this.tried.set(true);
    if (this.emailError() || !this.passwordOk()) return;
    this.pending.set(true);
    this.error.set(null);
    try {
      // Lowercase: the email is the identity key everywhere (roster id, rules).
      const cred = await createUserWithEmailAndPassword(this.auth, this.normalized(), this.password());
      await sendEmailVerification(cred.user);
      // The session becomes "unverified" and the app opens the verification screen.
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.pending.set(false);
    }
  }
}
