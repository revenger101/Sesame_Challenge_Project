import { Component, inject, signal } from '@angular/core';
import { deleteUser } from 'firebase/auth';
import { deleteDoc } from 'firebase/firestore';

import { refs } from '../../core/data/refs';
import { AUTH, FIRESTORE } from '../../core/firebase/firebase.providers';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import { IONIC } from '../../shared/ionic';

import { AuthLayoutComponent } from './auth-layout.component';

@Component({
  selector: 'app-not-allowed',
  imports: [AuthLayoutComponent, ...IONIC],
  template: `
    <ion-content>
      <app-auth-layout>
        <div class="auth__icon auth__icon--warning">
          <ion-icon
            [name]="session.status() === 'noEdition' ? 'hourglass-outline' : 'lock-closed-outline'"
            aria-hidden="true"
          />
        </div>
        @if (session.status() === 'noEdition') {
          <h1 class="auth__h1">Aucune édition en cours</h1>
          <p class="auth__sub">
            Le Challenge n’est pas encore ouvert. Vous recevrez un e-mail dès l’ouverture des inscriptions.
          </p>
        } @else {
          <h1 class="auth__h1">Adresse non inscrite</h1>
          <p class="auth__sub">
            <strong class="break">{{ session.email() }}</strong> ne figure pas dans la liste du Challenge en cours, ou
            son accès a été désactivé.
          </p>
          <p class="auth__sub">
            Reconnectez-vous avec votre adresse SESAME, ou demandez votre inscription à la coordination.
          </p>
        }
        <div class="auth__actions">
          @if (session.status() === 'noEdition') {
            <ion-button expand="block" size="large" (click)="retry()" [disabled]="pending()">Réessayer</ion-button>
            <ion-button expand="block" fill="outline" (click)="session.signOut()">Se déconnecter</ion-button>
          } @else {
            <ion-button expand="block" size="large" (click)="session.signOut()">Changer de compte</ion-button>
            <ion-button expand="block" fill="outline" (click)="retry()" [disabled]="pending()">Réessayer</ion-button>
          }
          <ion-button expand="block" fill="clear" color="danger" (click)="deleteAccount()"
            >Supprimer mon compte</ion-button
          >
        </div>
      </app-auth-layout>
    </ion-content>
  `,
})
export class NotAllowedPage {
  private readonly auth = inject(AUTH);
  private readonly db = inject(FIRESTORE);
  private readonly ui = inject(UiService);
  protected readonly session = inject(SessionService);
  protected readonly pending = signal(false);

  protected async retry(): Promise<void> {
    this.pending.set(true);
    try {
      await this.session.refresh();
    } catch (err) {
      void this.ui.error(err);
    } finally {
      this.pending.set(false);
    }
  }

  /** An account created with a wrong address can be removed by its owner. */
  protected async deleteAccount(): Promise<void> {
    const user = this.auth.currentUser;
    if (!user) return;
    const ok = await this.ui.confirm({
      header: 'Supprimer le compte ?',
      message: 'Votre compte de connexion sera supprimé. Vous pourrez en recréer un avec la bonne adresse.',
      confirmText: 'Supprimer',
      destructive: true,
    });
    if (!ok) return;
    await this.ui.busy(
      async () => {
        // Profile first: once the auth account is gone the rules no longer let us delete it.
        await deleteDoc(refs.user(this.db, user.uid)).catch((e) => console.warn('Profile not deleted', e));
        await deleteUser(user);
      },
      { success: 'Compte supprimé.' },
    );
  }
}
