import { Component, computed, inject, input, signal, type OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  applyActionCode,
  confirmPasswordReset,
  signInWithEmailAndPassword,
  verifyPasswordResetCode,
} from 'firebase/auth';

import { AUTH } from '../../core/firebase/firebase.providers';
import { errorMessage } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { IONIC } from '../../shared/ionic';

import { AuthLayoutComponent } from './auth-layout.component';
import { MIN_PASSWORD } from './password';

type Step = 'checking' | 'password' | 'confirmEmail' | 'passwordDone' | 'emailDone' | 'invalid';

/** The link itself is wrong: expired, already used, or cut by the mail program. */
const DEAD_LINK = new Set(['auth/expired-action-code', 'auth/invalid-action-code', 'auth/user-not-found']);

/**
 * Target of the links in the account e-mails (new password, address to verify):
 * the "action URL" of the templates in the Firebase console points here, with
 * `?mode=…&oobCode=…`.
 *
 * Verifying takes a click on purpose: mail filters open links to scan them, and
 * a code used on load would already be spent when the person arrives.
 */
@Component({
  selector: 'app-auth-action',
  imports: [FormsModule, AuthLayoutComponent, ...IONIC],
  template: `
    <ion-content>
      <app-auth-layout>
        @switch (step()) {
          @case ('checking') {
            <div class="auth__icon"><ion-icon name="hourglass-outline" aria-hidden="true" /></div>
            <h1 class="auth__h1">Vérification du lien…</h1>
            <ion-progress-bar type="indeterminate" />
          }

          @case ('password') {
            <div class="auth__icon"><ion-icon name="key-outline" aria-hidden="true" /></div>
            <h1 class="auth__h1">Nouveau mot de passe</h1>
            @if (email()) {
              <p class="auth__sub">
                Pour le compte <strong class="break">{{ email() }}</strong>.
              </p>
            }
            <form class="auth__form" (ngSubmit)="savePassword()">
              <!-- Lets password managers update the right account. -->
              <input
                type="text"
                class="sr-only"
                autocomplete="username"
                tabindex="-1"
                aria-hidden="true"
                readonly
                [value]="email()"
              />
              <ion-input
                fill="outline"
                label="Nouveau mot de passe"
                labelPlacement="stacked"
                type="password"
                name="password"
                autocomplete="new-password"
                [class.ion-touched]="tried()"
                [class.ion-invalid]="tried() && !lengthOk()"
                [(ngModel)]="password"
              >
                <ion-icon slot="start" name="lock-closed-outline" aria-hidden="true" />
                <ion-input-password-toggle slot="end" />
              </ion-input>
              <p
                class="auth__check"
                [class.auth__check--ok]="lengthOk()"
                [class.auth__check--bad]="tried() && !lengthOk()"
              >
                <ion-icon [name]="lengthOk() ? 'checkmark-circle' : 'ellipse-outline'" aria-hidden="true" />
                {{ minPassword }} caractères minimum
              </p>
              <ion-input
                fill="outline"
                label="Confirmer le mot de passe"
                labelPlacement="stacked"
                type="password"
                name="confirm"
                autocomplete="new-password"
                errorText="Les deux mots de passe ne correspondent pas."
                [class.ion-touched]="tried() || confirm().length >= password().length"
                [class.ion-invalid]="
                  !!confirm() && (tried() || confirm().length >= password().length) && confirm() !== password()
                "
                [(ngModel)]="confirm"
              >
                <ion-icon slot="start" name="shield-checkmark-outline" aria-hidden="true" />
              </ion-input>
              @if (error()) {
                <div class="callout callout--danger" role="alert">{{ error() }}</div>
              }
              <ion-button expand="block" size="large" type="submit" [disabled]="pending()"
                >Enregistrer le mot de passe</ion-button
              >
            </form>
          }

          @case ('confirmEmail') {
            <div class="auth__icon"><ion-icon name="mail-unread-outline" aria-hidden="true" /></div>
            <h1 class="auth__h1">Confirmez votre adresse</h1>
            <p class="auth__sub">Une dernière étape avant d’accéder au Challenge.</p>
            @if (error()) {
              <div class="callout callout--danger" role="alert">{{ error() }}</div>
            }
            <div class="auth__actions">
              <ion-button expand="block" size="large" (click)="verifyEmail()" [disabled]="pending()"
                >Confirmer mon adresse</ion-button
              >
            </div>
          }

          @case ('passwordDone') {
            <div class="auth__icon"><ion-icon name="checkmark-circle-outline" aria-hidden="true" /></div>
            <h1 class="auth__h1">Mot de passe modifié</h1>
            <p class="auth__sub" role="status">
              @if (stillSignedIn()) {
                Vous restez connecté sur cet appareil. Les autres appareils devront se reconnecter.
              } @else {
                Connectez-vous avec votre nouveau mot de passe.
              }
            </p>
            <div class="auth__actions">
              <ion-button expand="block" size="large" (click)="proceed()" [disabled]="pending()">{{
                stillSignedIn() ? 'Continuer' : 'Se connecter'
              }}</ion-button>
            </div>
          }

          @case ('emailDone') {
            <div class="auth__icon"><ion-icon name="checkmark-circle-outline" aria-hidden="true" /></div>
            <h1 class="auth__h1">Adresse confirmée</h1>
            <p class="auth__sub" role="status">
              Votre compte est actif. Si l’application est ouverte ailleurs, vous pouvez aussi y retourner.
            </p>
            <div class="auth__actions">
              <ion-button expand="block" size="large" (click)="proceed()" [disabled]="pending()"
                >Ouvrir l’application</ion-button
              >
            </div>
          }

          @case ('invalid') {
            <div class="auth__icon auth__icon--warning"><ion-icon name="warning-outline" aria-hidden="true" /></div>
            <h1 class="auth__h1">Lien expiré ou déjà utilisé</h1>
            <p class="auth__sub" role="alert">
              Chaque lien ne fonctionne qu’une seule fois et pendant une durée limitée. Seul le dernier e-mail reçu est
              valable.
            </p>
            <div class="auth__actions">
              @if (mode() === 'verifyEmail') {
                <ion-button expand="block" size="large" (click)="proceed()" [disabled]="pending()"
                  >Me connecter pour recevoir un nouveau lien</ion-button
                >
              } @else {
                <ion-button expand="block" size="large" routerLink="/auth/forgot">Demander un nouveau lien</ion-button>
                <ion-button expand="block" fill="clear" routerLink="/auth/login">Retour à la connexion</ion-button>
              }
            </div>
          }
        }
      </app-auth-layout>
    </ion-content>
  `,
})
export class AuthActionPage implements OnInit {
  private readonly auth = inject(AUTH);
  private readonly router = inject(Router);
  private readonly session = inject(SessionService);

  /** Query parameters of the link (withComponentInputBinding). */
  readonly mode = input<string>();
  readonly oobCode = input<string>();

  protected readonly minPassword = MIN_PASSWORD;
  protected readonly step = signal<Step>('checking');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly confirm = signal('');
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly stillSignedIn = signal(false);

  protected readonly tried = signal(false);
  protected readonly lengthOk = computed(() => this.password().length >= MIN_PASSWORD);
  protected readonly passwordReady = computed(
    () => this.password().length >= MIN_PASSWORD && this.confirm() === this.password(),
  );

  ngOnInit(): void {
    const code = this.oobCode();
    if (code && this.mode() === 'verifyEmail') this.step.set('confirmEmail');
    else if (code && this.mode() === 'resetPassword') void this.openReset(code);
    else this.step.set('invalid');
  }

  private async openReset(code: string): Promise<void> {
    try {
      this.email.set(await verifyPasswordResetCode(this.auth, code));
      this.step.set('password');
    } catch (err) {
      this.fail(err, 'password');
    }
  }

  protected async savePassword(): Promise<void> {
    this.tried.set(true);
    if (!this.passwordReady()) return;
    this.pending.set(true);
    this.error.set(null);
    try {
      await confirmPasswordReset(this.auth, this.oobCode()!, this.password());
      // Changing the password ends every session: renew the one open here, if it is the same person.
      if (this.email() && this.auth.currentUser?.email?.toLowerCase() === this.email().toLowerCase()) {
        const renewed = await signInWithEmailAndPassword(this.auth, this.email(), this.password()).catch(() => null);
        this.stillSignedIn.set(!!renewed);
      }
      this.password.set('');
      this.confirm.set('');
      this.step.set('passwordDone');
    } catch (err) {
      this.fail(err, 'password');
    } finally {
      this.pending.set(false);
    }
  }

  protected async verifyEmail(): Promise<void> {
    this.pending.set(true);
    this.error.set(null);
    try {
      await applyActionCode(this.auth, this.oobCode()!);
      await this.session.refresh().catch(() => undefined);
      this.step.set('emailDone');
    } catch (err) {
      // A second click on the same link: fine if the address of this session is already verified.
      await this.session.refresh().catch(() => undefined);
      if (this.auth.currentUser?.emailVerified) this.step.set('emailDone');
      else this.fail(err, 'confirmEmail');
    } finally {
      this.pending.set(false);
    }
  }

  /** The guards send everyone to the right page: home, sign-in or "verify your address". */
  protected async proceed(): Promise<void> {
    this.pending.set(true);
    try {
      const other = this.auth.currentUser?.email?.toLowerCase();
      // Someone else is signed in on this device: they must not inherit this person's link.
      if (this.step() === 'passwordDone' && !this.stillSignedIn() && other) await this.session.signOut();
      await this.router.navigateByUrl('/app/home', { replaceUrl: true });
    } finally {
      this.pending.set(false);
    }
  }

  /** A dead link ends here; anything else (network, weak password) can be retried. */
  private fail(err: unknown, retry: Step): void {
    const code = (err as { code?: string } | null)?.code ?? '';
    if (DEAD_LINK.has(code)) {
      this.step.set('invalid');
      return;
    }
    this.error.set(errorMessage(err));
    this.step.set(retry);
  }
}
