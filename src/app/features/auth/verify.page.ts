import { Component, DOCUMENT, inject, signal, type OnDestroy } from '@angular/core';
import { sendEmailVerification } from 'firebase/auth';

import { AUTH } from '../../core/firebase/firebase.providers';
import { errorMessage } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { IONIC } from '../../shared/ionic';

import { AuthLayoutComponent } from './auth-layout.component';
import { GoogleButtonComponent } from './google-button.component';

const RESEND_COOLDOWN_S = 60;

@Component({
  selector: 'app-verify',
  imports: [AuthLayoutComponent, GoogleButtonComponent, ...IONIC],
  host: { '(document:visibilitychange)': 'checkQuietly()' },
  template: `
    <ion-content>
      <app-auth-layout>
        <div class="auth__icon"><ion-icon name="mail-unread-outline" aria-hidden="true" /></div>
        <h1 class="auth__h1">Vérifiez votre boîte mail</h1>
        <p class="auth__sub">
          Un lien vient d’être envoyé à <strong class="break">{{ session.email() }}</strong>
        </p>
        <ol class="auth__steps">
          <li>Ouvrez l’e-mail « Confirmez votre adresse »</li>
          <li>Touchez le lien, puis revenez ici</li>
        </ol>

        @if (message()) {
          <div
            class="callout"
            [class.callout--danger]="isError()"
            [class.callout--info]="!isError()"
            [attr.role]="isError() ? 'alert' : 'status'"
          >
            {{ message() }}
          </div>
        }

        <div class="auth__actions">
          <ion-button expand="block" size="large" (click)="check()" [disabled]="pending()"
            >J’ai cliqué sur le lien</ion-button
          >
          <ion-button expand="block" fill="outline" (click)="resend()" [disabled]="cooldown() > 0 || pending()">
            Renvoyer l’e-mail{{ cooldown() > 0 ? ' (' + cooldown() + ' s)' : '' }}
          </ion-button>
          <ion-button expand="block" fill="clear" color="medium" (click)="session.signOut()"
            >Utiliser une autre adresse</ion-button
          >
        </div>

        <p class="auth__note">Rien reçu ? Regardez dans les courriers indésirables.</p>
        <p class="auth__note">
          Un lien qui ne marche pas ? Si {{ session.email() }} est une adresse Google, comme celles de SESAME, ce bouton
          suffit à la confirmer.
        </p>
        <app-google-button [email]="session.email()" />
      </app-auth-layout>
    </ion-content>
  `,
})
export class VerifyPage implements OnDestroy {
  private readonly auth = inject(AUTH);
  private readonly document = inject(DOCUMENT);
  protected readonly session = inject(SessionService);

  protected readonly pending = signal(false);
  protected readonly message = signal<string | null>(null);
  protected readonly isError = signal(false);
  protected readonly cooldown = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

  /** Back from the mail program: no need to press the button. Any failure is left to the button. */
  protected async checkQuietly(): Promise<void> {
    if (this.document.hidden || this.pending() || this.session.status() !== 'unverified') return;
    const user = this.auth.currentUser;
    await user?.reload().catch(() => undefined);
    if (user?.emailVerified) await this.check();
  }

  protected async check(): Promise<void> {
    this.pending.set(true);
    try {
      await this.session.refresh();
      if (this.session.status() === 'unverified')
        this.show('Adresse pas encore vérifiée. Ouvrez le lien reçu par e-mail.', false);
    } catch (err) {
      this.show(errorMessage(err), true);
    } finally {
      this.pending.set(false);
    }
  }

  protected async resend(): Promise<void> {
    const user = this.auth.currentUser;
    if (!user) return;
    this.pending.set(true);
    try {
      await sendEmailVerification(user);
      this.show('Nouvel e-mail envoyé. Il arrive en quelques minutes.', false);
      this.startCooldown();
    } catch (err) {
      this.show(errorMessage(err), true);
    } finally {
      this.pending.set(false);
    }
  }

  private show(text: string, error: boolean): void {
    this.message.set(text);
    this.isError.set(error);
  }

  private startCooldown(): void {
    this.cooldown.set(RESEND_COOLDOWN_S);
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      this.cooldown.update((s) => Math.max(0, s - 1));
      if (this.cooldown() === 0 && this.timer) clearInterval(this.timer);
    }, 1000);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
