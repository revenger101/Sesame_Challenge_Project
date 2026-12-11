import { Component, inject, signal, type OnDestroy } from '@angular/core';
import { sendEmailVerification } from 'firebase/auth';

import { AUTH } from '../../core/firebase/firebase.providers';
import { errorMessage } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { IONIC } from '../../shared/ionic';

const RESEND_COOLDOWN_S = 60;

@Component({
  selector: 'app-verify',
  imports: [...IONIC],
  template: `
    <ion-content>
      <div class="auth-card">
        <div class="auth-logo"><ion-icon name="mail-outline" /></div>
        <h1>Vérifiez votre adresse</h1>
        <p>
          Un lien de vérification a été envoyé à <strong>{{ session.email() }}</strong>. Ouvrez-le, puis revenez ici.
        </p>
        <p class="muted small">Le message peut arriver dans les indésirables.</p>

        @if (message()) {
          <div class="callout" [class.callout--danger]="isError()" [class.callout--info]="!isError()">
            {{ message() }}
          </div>
        }

        <ion-button expand="block" (click)="check()" [disabled]="pending()">J’ai cliqué sur le lien</ion-button>
        <ion-button expand="block" fill="outline" (click)="resend()" [disabled]="cooldown() > 0 || pending()">
          Renvoyer le lien{{ cooldown() > 0 ? ' (' + cooldown() + ' s)' : '' }}
        </ion-button>
        <ion-button expand="block" fill="clear" color="medium" (click)="session.signOut()"
          >Utiliser une autre adresse</ion-button
        >
      </div>
    </ion-content>
  `,
})
export class VerifyPage implements OnDestroy {
  private readonly auth = inject(AUTH);
  protected readonly session = inject(SessionService);

  protected readonly pending = signal(false);
  protected readonly message = signal<string | null>(null);
  protected readonly isError = signal(false);
  protected readonly cooldown = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;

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
      this.show('Nouveau lien envoyé.', false);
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
