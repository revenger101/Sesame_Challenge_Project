import { Component, computed, inject } from '@angular/core';

import { live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { normalizeEmail, type AdminEntry } from '../../../domain/models';
import { isValidEmail } from '../../../domain/roster-import';
import { MeButtonComponent } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

@Component({
  selector: 'app-admins',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Administrateurs</ion-title>
        <ion-buttons slot="end">
          <ion-button
            class="act"
            color="primary"
            fill="solid"
            (click)="add()"
            title="Ajouter un administrateur"
            aria-label="Ajouter un administrateur"
            ><ion-icon slot="start" name="person-add-outline" /><span class="btn-label">Ajouter</span></ion-button
          >
        </ion-buttons>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow stack">
        <p class="hint">
          Les administrateurs ont tous les droits sur toutes les éditions, y compris archivées : création d’éditions,
          choix de l’édition active, attribution du rôle de coordinateur. Gardez cette liste courte.
        </p>
        @if (admins() === undefined) {
          <ion-progress-bar type="indeterminate" />
        } @else {
          <ion-list lines="full" class="panel ion-no-padding">
            @for (a of sorted(); track a.email) {
              <ion-item>
                <ion-icon slot="start" name="key-outline" aria-hidden="true" />
                <div class="item-flex">
                  <ion-label class="ion-text-wrap">
                    <h3 class="break">{{ a.email }}</h3>
                    <p class="break">Ajouté par {{ a.addedByEmail || '—' }} le {{ a.addedAt | frDate: 'date' }}</p>
                  </ion-label>
                  @if (a.email === session.email()) {
                    <div class="item-flex__side"><ion-badge color="primary">Vous</ion-badge></div>
                  }
                </div>
                @if (a.email !== session.email()) {
                  <ion-button
                    slot="end"
                    class="icon-btn"
                    fill="clear"
                    color="danger"
                    (click)="remove(a)"
                    title="Retirer"
                    aria-label="Retirer"
                    ><ion-icon slot="icon-only" name="person-remove-outline"
                  /></ion-button>
                }
              </ion-item>
            }
          </ion-list>
        }
      </div>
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
