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

const CHOOSE_PASSWORD = 'Choisissez un mot de passe.';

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
            label="Adresse e-mail"
            labelPlacement="stacked"
            type="email"
            name="email"
            autocomplete="email"
            inputmode="email"
            [(ngModel)]="email"
          >
            <ion-icon slot="start" name="mail-outline" aria-hidden="true" />
          </ion-input>
          <ion-input
            fill="outline"
            label="Mot de passe ({{ minPassword }} caractères minimum)"
            labelPlacement="stacked"
            type="password"
            name="password"
            autocomplete="new-password"
            [(ngModel)]="password"
          >
            <ion-icon slot="start" name="lock-closed-outline" aria-hidden="true" />
            <ion-input-password-toggle slot="end" />
          </ion-input>
          <ion-input
            fill="outline"
            label="Confirmer le mot de passe"
            labelPlacement="stacked"
            type="password"
            name="confirm"
            autocomplete="new-password"
            [(ngModel)]="confirm"
          >
            <ion-icon slot="start" name="shield-checkmark-outline" aria-hidden="true" />
          </ion-input>

          @if (domainWarning()) {
            <div class="callout callout--warning">
              Cette adresse n’est pas une adresse &#64;{{ domain }}. Elle ne fonctionnera que si la coordination l’a
              inscrite.
            </div>
          }
          @for (problem of shownProblems(); track problem) {
            <div class="callout callout--danger">{{ problem }}</div>
          }
          @if (error()) {
            <div class="callout callout--danger" role="alert">{{ error() }}</div>
          }

          <ion-button
            expand="block"
            size="large"
            type="submit"
            [disabled]="pending() || problems().length > 0 || !email()"
          >
            @if (pending()) {
              <ion-spinner name="crescent" />
            } @else {
              Créer le compte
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
  protected readonly confirm = signal('');
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly normalized = computed(() => this.email().trim().toLowerCase());

  protected readonly domainWarning = computed(() => {
    const email = this.normalized();
    return !!this.domain && isValidEmail(email) && !email.endsWith('@' + this.domain);
  });

  protected readonly problems = computed(() => {
    const out: string[] = [];
    const email = this.normalized();
    if (email && !isValidEmail(email)) out.push('Adresse e-mail invalide.');
    if (this.password() && this.password().length < MIN_PASSWORD)
      out.push(`Le mot de passe doit contenir au moins ${MIN_PASSWORD} caractères.`);
    if (this.confirm() && this.confirm() !== this.password()) out.push('Les mots de passe ne correspondent pas.');
    if (!this.password()) out.push(CHOOSE_PASSWORD);
    return out;
  });

  /** A blank password keeps the button disabled without greeting a fresh form with an error. */
  protected readonly shownProblems = computed(() => this.problems().filter((p) => p !== CHOOSE_PASSWORD));

  protected async submit(): Promise<void> {
    if (this.problems().length > 0 || this.confirm() !== this.password()) return;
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
