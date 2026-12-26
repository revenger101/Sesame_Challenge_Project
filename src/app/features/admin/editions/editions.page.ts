import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import { RosterRepository } from '../../../core/data/roster.repository';
import { PHASE_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { defaultEdition, editionFromTemplate, validateEditionSettings } from '../../../domain/edition-defaults';
import type { Edition, Role } from '../../../domain/models';
import type { ImportRow } from '../../../domain/roster-import';
import { MeButtonComponent } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

interface CreateForm {
  year: number;
  name: string;
  /** Edition whose settings are copied; '' = defaults of the cahier des charges. */
  templateId: string;
  copyStaff: boolean;
  activate: boolean;
}

const STAFF_ROLES: readonly Role[] = ['coordinator', 'supervisor', 'evaluator', 'expert'];

@Component({
  selector: 'app-editions',
  imports: [MeButtonComponent, FormsModule, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Éditions</ion-title>
        <ion-buttons slot="end">
          <ion-button
            class="act"
            color="primary"
            fill="solid"
            (click)="openCreate()"
            title="Nouvelle édition"
            aria-label="Nouvelle édition"
            ><ion-icon slot="start" name="add-outline" /><span class="btn-label">Nouvelle édition</span></ion-button
          >
        </ion-buttons>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow stack">
        <p class="hint">
          L’édition <strong>active</strong> est celle que voient les étudiants et l’équipe pédagogique. Une édition
          <strong>archivée</strong> reste consultable mais n’est plus modifiable (sauf par un administrateur).
        </p>

        @if (editions() === undefined) {
          <ion-progress-bar type="indeterminate" />
        } @else if (sorted().length === 0) {
          <div class="empty">
            <ion-icon name="flag-outline" />
            Aucune édition. Créez la première pour commencer.
          </div>
        } @else {
          <ion-list lines="full" class="panel ion-no-padding">
            @for (e of sorted(); track e.id) {
              <ion-item>
                <ion-icon slot="start" name="flag-outline" aria-hidden="true" />
                <div class="item-flex">
                  <ion-label class="ion-text-wrap">
                    <h3>{{ e.name }}</h3>
                    <p>{{ e.year }} · {{ phaseLabels[e.phase] }}</p>
                    @if (e.id === session.activeEditionId() || e.archived || e.id === session.editionId()) {
                      <div class="row badges">
                        @if (e.id === session.activeEditionId()) {
                          <ion-badge color="success">Active</ion-badge>
                        }
                        @if (e.archived) {
                          <ion-badge color="medium">Archivée</ion-badge>
                        }
                        @if (e.id === session.editionId()) {
                          <ion-badge color="primary">Affichée</ion-badge>
                        }
                      </div>
                    }
                  </ion-label>
                  <div class="item-flex__side">
                    @if (e.id !== session.activeEditionId() && !e.archived) {
                      <ion-button fill="outline" size="small" (click)="activate(e)">Rendre active</ion-button>
                    }
                    @if (e.id !== session.editionId()) {
                      <ion-button
                        class="icon-btn"
                        fill="clear"
                        (click)="view(e)"
                        title="Afficher cette édition"
                        aria-label="Afficher cette édition"
                        ><ion-icon slot="icon-only" name="eye-outline"
                      /></ion-button>
                    }
                    <ion-button
                      class="icon-btn"
                      fill="clear"
                      [color]="e.archived ? 'primary' : 'medium'"
                      (click)="toggleArchive(e)"
                      [title]="e.archived ? 'Désarchiver' : 'Archiver'"
                      [attr.aria-label]="e.archived ? 'Désarchiver' : 'Archiver'"
                    >
                      <ion-icon slot="icon-only" [name]="e.archived ? 'lock-open-outline' : 'archive-outline'" />
                    </ion-button>
                  </div>
                </div>
              </ion-item>
            }
          </ion-list>
        }
      </div>

      <ion-modal aria-label="Nouvelle édition" [isOpen]="!!form()" (didDismiss)="form.set(null)">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-title>Nouvelle édition</ion-title>
              <ion-buttons slot="end"><ion-button (click)="form.set(null)">Fermer</ion-button></ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            @if (form(); as f) {
              <div class="form-grid">
                <ion-item
                  ><ion-input
                    label="Année"
                    labelPlacement="stacked"
                    type="number"
                    [(ngModel)]="f.year"
                    (ionChange)="yearChanged(f)"
                /></ion-item>
                <ion-item><ion-input label="Nom" labelPlacement="stacked" [(ngModel)]="f.name" /></ion-item>
                <ion-item class="span">
                  <ion-select
                    label="Paramètres de départ"
                    labelPlacement="stacked"
                    interface="popover"
                    [(ngModel)]="f.templateId"
                  >
                    <ion-select-option value="">Valeurs par défaut (cahier des charges)</ion-select-option>
                    @for (e of sorted(); track e.id) {
                      <ion-select-option [value]="e.id">Copier « {{ e.name }} »</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
                @if (f.templateId) {
                  <ion-item class="field-toggle span">
                    <ion-toggle [(ngModel)]="f.copyStaff"
                      >Reprendre l’équipe pédagogique (coordinateurs, encadrants, évaluateurs, experts)</ion-toggle
                    >
                  </ion-item>
                }
                <ion-item class="field-toggle span"
                  ><ion-toggle [(ngModel)]="f.activate">Rendre active immédiatement</ion-toggle></ion-item
                >
              </div>
              <p class="hint">
                Les dates, la phase (Préparation) et les réservations repartent de zéro ; règles d’équipe, barème,
                critères, prix et statuts sont repris. Tout reste modifiable dans Paramètres.
              </p>
              <div class="form-actions">
                <ion-button (click)="create(f)" [disabled]="!f.name.trim()">Créer</ion-button>
              </div>
            }
          </ion-content>
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
})
export class EditionsPage {
  protected readonly session = inject(SessionService);
  private readonly repo = inject(EditionsRepository);
  private readonly roster = inject(RosterRepository);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);

  protected readonly phaseLabels = PHASE_LABELS;
  protected readonly editions = live(this.repo.watchAll());
  protected readonly sorted = computed(() =>
    [...(this.editions() ?? [])].sort((a, b) => b.year - a.year || a.id.localeCompare(b.id)),
  );
  protected readonly form = signal<CreateForm | null>(null);

  protected openCreate(): void {
    const latest = this.sorted()[0];
    const year = Math.max(new Date().getFullYear(), (latest?.year ?? 0) + 1);
    this.form.set({
      year,
      name: defaultEdition(year).name,
      templateId: latest?.id ?? '',
      copyStaff: !!latest,
      activate: false,
    });
  }

  protected yearChanged(f: CreateForm): void {
    const year = Number(f.year);
    if (/\d{4}$/.test(f.name.trim()) && Number.isInteger(year)) f.name = f.name.trim().replace(/\d{4}$/, String(year));
  }

  protected async create(f: CreateForm): Promise<void> {
    const year = Math.trunc(Number(f.year));
    const template = this.sorted().find((e) => e.id === f.templateId) ?? null;
    const settings = template
      ? editionFromTemplate(template, year, f.name.trim())
      : { ...defaultEdition(year), name: f.name.trim() };
    const issues = validateEditionSettings(settings);
    if (issues.length > 0) {
      await this.ui.toast(issues.map((i) => i.message).join(' '), 'danger');
      return;
    }
    const id = await this.ui.busy(
      async () => {
        const newId = await this.repo.create(settings);
        if (template && f.copyStaff) {
          const staff = (await this.roster.list(template.id)).filter(
            (p) => p.active && p.roles.some((r) => STAFF_ROLES.includes(r)),
          );
          const rows: ImportRow[] = staff.map((p, i) => ({
            row: i + 1,
            email: p.email,
            firstName: p.firstName,
            lastName: p.lastName,
            program: p.program,
            // Students of last year are not carried over, even when they also had a staff role.
            roles: p.roles.filter((r) => STAFF_ROLES.includes(r)),
            action: 'create',
            changes: [],
          }));
          if (rows.length > 0) await this.roster.importRows(newId, rows, new Map());
        }
        if (f.activate) await this.repo.setActive(newId);
        return newId;
      },
      { message: 'Création de l’édition…', success: 'Édition créée.' },
    );
    if (!id) return;
    this.form.set(null);
    const open = await this.ui.confirm({
      header: 'Ouvrir la nouvelle édition ?',
      message: 'Pour la paramétrer et importer les étudiants.',
      confirmText: 'Ouvrir',
    });
    if (open) {
      await this.session.switchEdition(id);
      void this.router.navigateByUrl('/app/admin/settings');
    }
  }

  protected async view(e: Edition): Promise<void> {
    await this.session.switchEdition(e.id);
    void this.router.navigateByUrl('/app/admin/dashboard');
  }

  protected async activate(e: Edition): Promise<void> {
    const ok = await this.ui.confirm({
      header: `Rendre « ${e.name} » active ?`,
      message: 'Tous les utilisateurs non administrateurs basculent sur cette édition à leur prochaine connexion.',
      confirmText: 'Rendre active',
    });
    if (ok) await this.ui.busy(() => this.repo.setActive(e.id), { success: 'Édition active modifiée.' });
  }

  protected async toggleArchive(e: Edition): Promise<void> {
    const archive = !e.archived;
    const ok = await this.ui.confirm({
      header: archive ? `Archiver « ${e.name} » ?` : `Désarchiver « ${e.name} » ?`,
      message: archive
        ? `Plus aucune modification possible sauf par un administrateur. ${e.id === this.session.activeEditionId() ? 'Attention : c’est l’édition active.' : ''}`
        : 'L’édition redevient modifiable par la coordination.',
      confirmText: archive ? 'Archiver' : 'Désarchiver',
      destructive: archive,
    });
    if (ok)
      await this.ui.busy(() =>
        this.repo.patch(e, { archived: archive }, archive ? 'edition.archive' : 'edition.unarchive'),
      );
  }
}
