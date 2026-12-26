import { Component, computed, inject } from '@angular/core';

import { live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { normalizeEmail, type AdminEntry } from '../../../domain/models';
import { isValidEmail } from '../../../domain/roster-import';
import { DS } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

@Component({
  selector: 'app-admins',
  imports: [...DS, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <app-plus-back />
        <ion-title>Administrateurs</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        <p class="ds-lead">Tous les droits, sur toutes les éditions</p>
        @if (admins() === undefined) {
          <ion-skeleton-text animated style="height: 120px; border-radius: 18px" />
        } @else {
          <ul class="ds-list">
            @for (a of sorted(); track a.email) {
              <li class="ds-row">
                <span class="ds-row__icon"><ion-icon name="key-outline" aria-hidden="true" /></span>
                <span class="ds-row__main">
                  <span class="ds-row__title break">{{ a.email }}</span>
                  <span class="ds-row__sub"
                    >Depuis le {{ a.addedAt | frDate: 'date'
                    }}{{ a.addedByEmail ? ' · par ' + a.addedByEmail : '' }}</span
                  >
                </span>
                @if (a.email === session.email()) {
                  <span class="ds-badge ds-badge--info">Vous</span>
                } @else {
                  <button
                    type="button"
                    class="ds-link-btn ds-link-btn--danger"
                    (click)="remove(a)"
                    [attr.aria-label]="'Retirer ' + a.email"
                  >
                    Retirer
                  </button>
                }
              </li>
            }
          </ul>
        }
        <p class="ds-note">
          <ion-icon name="shield-checkmark-outline" aria-hidden="true" />
          Gardez cette liste courte : un administrateur peut créer des éditions, choisir l’édition active et nommer des
          coordinateurs.
        </p>
        <div class="ds-fab-space"></div>
      </div>

      <ion-fab slot="fixed" vertical="bottom" horizontal="end">
        <button type="button" class="ds-fab" (click)="add()">
          <ion-icon name="person-add-outline" aria-hidden="true" />Ajouter
        </button>
      </ion-fab>
    </ion-content>
  `,
})
export class AdminsPage {
  protected readonly session = inject(SessionService);
  private readonly repo = inject(EditionsRepository);
  private readonly ui = inject(UiService);

  protected readonly admins = live(this.repo.watchAdmins());
  protected readonly sorted = computed(() => [...(this.admins() ?? [])].sort((a, b) => a.email.localeCompare(b.email)));

  protected async add(): Promise<void> {
    const raw = await this.ui.prompt({
      header: 'Nouvel administrateur',
      message: 'Adresse e-mail institutionnelle :',
      placeholder: 'prenom.nom@…',
      required: true,
    });
    if (raw === null) return;
    const email = normalizeEmail(raw);
    if (!isValidEmail(email)) {
      await this.ui.toast('Adresse e-mail invalide.', 'danger');
      return;
    }
    if (this.sorted().some((a) => a.email === email)) {
      await this.ui.toast('Cette personne est déjà administratrice.', 'warning');
      return;
    }
    const ok = await this.ui.confirm({
      header: `Donner tous les droits à ${email} ?`,
      message: 'Accès complet à toutes les éditions.',
      confirmText: 'Ajouter',
    });
    if (ok) await this.ui.busy(() => this.repo.addAdmin(email), { success: 'Administrateur ajouté.' });
  }

  protected async remove(a: AdminEntry): Promise<void> {
    const ok = await this.ui.confirm({
      header: `Retirer ${a.email} ?`,
      message: 'La personne perd ses droits d’administration.',
      confirmText: 'Retirer',
      destructive: true,
    });
    if (ok) await this.ui.busy(() => this.repo.removeAdmin(a.email), { success: 'Administrateur retiré.' });
  }
}
