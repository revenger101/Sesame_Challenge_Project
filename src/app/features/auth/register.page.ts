import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { createUserWithEmailAndPassword, sendEmailVerification } from 'firebase/auth';

import { APP_ENV, AUTH } from '../../core/firebase/firebase.providers';
import { errorMessage } from '../../core/i18n/fr';
import { isValidEmail } from '../../domain/roster-import';
import { IONIC } from '../../shared/ionic';

const MIN_PASSWORD = 8;

@Component({
  selector: 'app-register',
  imports: [FormsModule, ...IONIC],
  template: `
    <ion-content>
      <div class="auth-card">
        <div class="auth-logo">CE</div>
        <h1>Créer mon compte</h1>
        <p class="muted">
          Utilisez l’adresse inscrite par la coordination{{ domain ? ' (…@' + domain + ')' : '' }}. Un lien de
          vérification vous sera envoyé.
        </p>

        <form (ngSubmit)="submit()">
          <ion-list lines="full">
            <ion-item>
              <ion-input
                label="Adresse e-mail"
                labelPlacement="stacked"
                type="email"
                name="email"
                autocomplete="email"
                inputmode="email"
                [(ngModel)]="email"
              />
            </ion-item>
            <ion-item>
              <ion-input
                label="Mot de passe ({{ minPassword }} caractères minimum)"
                labelPlacement="stacked"
                type="password"
                name="password"
                autocomplete="new-password"
                [(ngModel)]="password"
              >
                <ion-input-password-toggle slot="end" />
              </ion-input>
            </ion-item>
            <ion-item>
              <ion-input
                label="Confirmer le mot de passe"
                labelPlacement="stacked"
                type="password"
                name="confirm"
                autocomplete="new-password"
                [(ngModel)]="confirm"
              />
            </ion-item>
          </ion-list>

          @if (domainWarning()) {
            <div class="callout callout--warning">
              Cette adresse n’est pas une adresse &#64;{{ domain }}. Elle ne fonctionnera que si la coordination l’a
              inscrite.
            </div>
          }
          @for (problem of problems(); track problem) {
            <div class="callout callout--danger">{{ problem }}</div>
          }
          @if (error()) {
            <div class="callout callout--danger">{{ error() }}</div>
          }

          <ion-button
            expand="block"
            type="submit"
            class="ion-margin-top"
            [disabled]="pending() || problems().length > 0 || !email()"
          >
            @if (pending()) {
              <ion-spinner name="crescent" />
            } @else {
              Créer le compte
            }
          </ion-button>
        </form>
        <ion-button fill="clear" expand="block" routerLink="/auth/login">J’ai déjà un compte</ion-button>
      </div>
    </ion-content>
  `,
})
export class RegisterPage {
  private readonly auth = inject(AUTH);
  protected readonly domain = inject(APP_ENV).institutionalDomain;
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
    if (!this.password()) out.push('Choisissez un mot de passe.');
    return out;
  });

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
