import { Component, computed, inject, signal } from '@angular/core';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import { RosterRepository } from '../../../core/data/roster.repository';
import { ExportService } from '../../../core/export/export.service';
import { IMPORT_FIELD_LABELS, importErrorLabel, ROLE_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import type { Role } from '../../../domain/models';
import { counted } from '../../../domain/plural';
import {
  buildImportPreview,
  type ImportField,
  type ImportPreview,
  type ImportRow,
} from '../../../domain/roster-import';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';

const FIELDS: ImportField[] = ['lastName', 'firstName', 'email', 'program', 'roles'];
const PREVIEW_ROWS = 100;
const FIRST_ROWS = 8;

@Component({
  selector: 'app-import',
  imports: [...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button defaultHref="/app/admin/people" text="" aria-label="Retour"
        /></ion-buttons>
        <ion-title>Importer</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        <ol class="ds-wizard" aria-label="Étapes de l’import">
          <li [class.is-done]="!!preview()" [attr.aria-current]="!preview() ? 'step' : null"><b>1</b>Fichier</li>
          <li [class.is-current]="!!preview()" [attr.aria-current]="preview() ? 'step' : null"><b>2</b>Vérifier</li>
          <li><b>3</b>Importer</li>
        </ol>

        <label
          class="ds-card ds-drop"
          [class.ds-drop--over]="over()"
          (dragover)="over.set(true)"
          (dragleave)="over.set(false)"
          (drop)="over.set(false)"
        >
          <span class="ds-row__icon" [class.ds-row__icon--ok]="!!fileName()"
            ><ion-icon [name]="fileName() ? 'document-text-outline' : 'cloud-upload-outline'" aria-hidden="true"
          /></span>
          <span class="ds-row__main">
            <span class="ds-row__title break">{{ fileName() || 'Choisir un fichier' }}</span>
            <span class="ds-row__sub">{{
              fileName() ? 'Toucher pour en choisir un autre' : 'Excel (.xlsx, .xls) ou CSV, une ligne par personne'
            }}</span>
          </span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            aria-label="Fichier à importer"
            (change)="onFile($event)"
            [disabled]="session.readOnly()"
          />
        </label>
        <button type="button" class="ds-link-btn" style="margin-top: 10px" (click)="downloadTemplate()">
          <ion-icon name="download-outline" aria-hidden="true" />Télécharger le modèle
        </button>
        @if (!preview()) {
          <p class="ds-note">
            <ion-icon name="information-circle-outline" aria-hidden="true" />
            Colonnes : Nom, Prénom, Adresse institutionnelle, Formation ({{ programIds() }}) et, facultatif, Rôles
            (étudiant par défaut).
          </p>
        }

        @if (preview(); as p) {
          <div class="ds-band ds-block">
            <div>
              <b>{{ p.summary.create }}</b><span>{{ p.summary.create > 1 ? 'nouvelles' : 'nouvelle' }}</span>
            </div>
            <div>
              <b>{{ p.summary.update }}</b><span>{{ p.summary.update > 1 ? 'mises à jour' : 'mise à jour' }}</span>
            </div>
            <div [class.ds-band__bad]="p.errors.length > 0">
              <b>{{ p.errors.length }}</b><span>{{ p.errors.length > 1 ? 'erreurs' : 'erreur' }}</span>
            </div>
          </div>
          @if (p.summary.unchanged > 0) {
            <p class="ds-small ds-muted">
              {{ p.summary.unchanged | counted: 'ligne inchangée' : 'lignes inchangées' }}.
            </p>
          }

          @if (p.errors.length > 0) {
            <h2 class="ds-sec">À corriger</h2>
            <ul class="ds-list">
              @for (err of p.errors.slice(0, 30); track $index) {
                <li class="ds-row">
                  <span class="ds-row__icon ds-row__icon--danger"
                    ><ion-icon name="alert-circle-outline" aria-hidden="true"
                  /></span>
                  <span class="ds-row__main">
                    <span class="ds-row__title">{{ err.row ? 'Ligne ' + err.row : 'Fichier' }}</span>
                    <span class="ds-row__sub">{{ errorLabel(err) }}</span>
                  </span>
                </li>
              }
            </ul>
            @if (p.errors.length > 30) {
              <p class="ds-small ds-muted">… et {{ p.errors.length - 30 | counted: 'autre' }}</p>
            }
          }

          @if (changes().length > 0) {
            <div class="ds-sec ds-sec--split">
              <h2>Aperçu</h2>
              @if (changes().length > shown() && shown() < previewRows) {
                <button type="button" class="ds-link-btn" (click)="shown.set(previewRows)">Tout voir</button>
              }
            </div>
            <ul class="ds-list">
              @for (r of changes().slice(0, shown()); track r.email) {
                <li class="ds-row">
                  <span [class]="'ds-badge ' + (r.action === 'create' ? 'ds-badge--ok' : 'ds-badge--info')">{{
                    r.action === 'create' ? 'Ajout' : 'Modif.'
                  }}</span>
                  <span class="ds-row__main">
                    <span class="ds-row__title">{{ r.lastName }} {{ r.firstName }}</span>
                    <span class="ds-row__sub">{{ changeText(r) }}</span>
                  </span>
                </li>
              }
            </ul>
            @if (changes().length > shown()) {
              <p class="ds-small ds-muted">
                … et {{ changes().length - shown() | counted: 'autre ligne' : 'autres lignes' }}.
              </p>
            }
            <ion-toggle class="ds-block" [checked]="notify()" (ionChange)="notify.set($event.detail.checked)">
              Envoyer un e-mail d’inscription aux nouvelles personnes ({{ p.summary.create }})
            </ion-toggle>
            <p class="ds-note">
              <ion-icon name="information-circle-outline" aria-hidden="true" />
              Les équipes et les comptes activés sont conservés ; les rôles importés s’ajoutent aux rôles existants.
            </p>
          }
          <p class="ds-small ds-muted">
            Colonnes reconnues :
            @for (f of fields; track f) {
              {{ fieldLabels[f] }} → {{ p.columns[f] ?? '—' }}{{ $last ? '' : ' · ' }}
            }
          </p>
        }
      </div>
    </ion-content>

    @if (preview(); as p) {
      <ion-footer class="ds-footbar">
        <div class="ds-savebar">
          <span class="ds-savebar__text">{{
            p.errors.length
              ? p.errors.length > 1
                ? 'Les lignes en erreur seront ignorées.'
                : 'La ligne en erreur sera ignorée.'
              : 'Rien n’est enregistré avant d’importer.'
          }}</span>
          <ion-button (click)="apply()" [disabled]="changes().length === 0 || session.readOnly()">
            Importer {{ changes().length }}
          </ion-button>
        </div>
      </ion-footer>
    }
  `,
})
export class ImportPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly roster = inject(RosterRepository);
  private readonly editions = inject(EditionsRepository);
  private readonly exporter = inject(ExportService);
  private readonly ui = inject(UiService);

  protected readonly fields = FIELDS;
  protected readonly fieldLabels = IMPORT_FIELD_LABELS;
  protected readonly previewRows = PREVIEW_ROWS;
  protected readonly errorLabel = importErrorLabel;

  private readonly existing = live(this.data.roster$);
  private readonly teams = live(this.data.teams$);
  private readonly rawRows = signal<Record<string, unknown>[] | null>(null);
  protected readonly fileName = signal('');
  protected readonly notify = signal(true);
  protected readonly shown = signal(FIRST_ROWS);
  /** A file is being dragged over the drop area. */
  protected readonly over = signal(false);

  protected readonly programIds = computed(() => (this.session.edition()?.programs ?? []).map((p) => p.id).join(', '));

  private readonly existingMap = computed(() => new Map((this.existing() ?? []).map((p) => [p.email, p])));

  /** Recomputed live: a roster change while previewing is taken into account. */
  protected readonly preview = computed<ImportPreview | null>(() => {
    const rows = this.rawRows();
    const edition = this.session.edition();
    if (!rows || !edition || this.existing() === undefined) return null;
    return buildImportPreview(rows, {
      programs: edition.programs,
      allowedDomains: edition.allowedEmailDomains,
      existing: this.existingMap(),
    });
  });

  protected readonly changes = computed(() =>
    (this.preview()?.rows ?? []).filter((r) => r.action === 'create' || r.changes.length > 0),
  );

  /** « LM3 · étudiant » for a new person, « Formation : ING4 → LM3 » for an update. */
  protected changeText(r: ImportRow): string {
    if (r.action === 'create') return [r.program, this.rolesText(r.roles).toLowerCase()].filter(Boolean).join(' · ');
    const before = this.existingMap().get(r.email);
    return r.changes
      .map((c) => {
        switch (c) {
          case 'program':
            return `Formation : ${before?.program ?? '—'} → ${r.program ?? '—'}`;
          case 'firstName':
            return `Prénom : ${before?.firstName ?? '—'} → ${r.firstName}`;
          case 'lastName':
            return `Nom : ${before?.lastName ?? '—'} → ${r.lastName}`;
          case 'roles': {
            const added = r.roles.filter((x) => !before?.roles.includes(x));
            return `Rôle${added.length > 1 ? 's' : ''} ajouté${added.length > 1 ? 's' : ''} : ${this.rolesText(added).toLowerCase()}`;
          }
        }
      })
      .join(' · ');
  }

  protected rolesText(roles: readonly Role[]): string {
    return roles.map((r) => ROLE_LABELS[r]).join(', ');
  }

  protected async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.fileName.set(file.name);
    const rows = await this.ui.busy(() => this.exporter.readSheet(file), { message: 'Lecture du fichier…' });
    this.rawRows.set(rows ?? null);
    input.value = ''; // the same file can be chosen again after a fix
    if (rows && rows.length === 0) void this.ui.toast('Le fichier ne contient aucune ligne.', 'warning');
  }

  protected async downloadTemplate(): Promise<void> {
    const first = this.session.edition()?.programs[0]?.id ?? 'ING4';
    await this.ui.busy(() =>
      this.exporter.excel('modele-import-challenge', [
        {
          name: 'Personnes',
          rows: [
            {
              Nom: 'Ben Salah',
              Prénom: 'Amira',
              'Adresse institutionnelle': 'amira.bensalah@sesame.com.tn',
              Formation: first,
              Rôles: 'étudiant',
            },
            {
              Nom: 'Trabelsi',
              Prénom: 'Karim',
              'Adresse institutionnelle': 'karim.trabelsi@sesame.com.tn',
              Formation: '',
              Rôles: 'encadrant, évaluateur',
            },
          ],
        },
      ]),
    );
  }

  protected async apply(): Promise<void> {
    const eid = this.session.editionId();
    const edition = this.session.edition();
    const rows = this.changes();
    if (!eid || !edition || rows.length === 0) return;
    const ok = await this.ui.confirm({
      header: `Importer ${counted(rows.length, 'ligne')} ?`,
      confirmText: 'Importer',
    });
    if (!ok) return;
    const result = await this.ui.busy(
      async () => {
        const r = await this.roster.importRows(eid, rows, this.existingMap(), this.teams() ?? []);
        const created = rows.filter((x) => x.action === 'create').map((x) => x.email);
        if (this.notify() && created.length > 0) {
          await this.editions.broadcast(eid, {
            toEmails: created,
            title: `Inscription : ${edition.name}`,
            body: 'Vous participez au Challenge d’Entreprendre. Activez votre compte avec cette adresse e-mail : « Continuer avec Google » suffit si c’est une adresse Google, sinon choisissez un mot de passe.',
            kind: 'broadcast',
            link: '/auth/register',
          });
        }
        return r;
      },
      { message: 'Import en cours…' },
    );
    if (result) {
      void this.ui.success(
        `${counted(result.created, 'personne créée', 'personnes créées')}, ${counted(result.updated, 'mise à jour', 'mises à jour')}.`,
      );
      this.rawRows.set(null);
      this.fileName.set('');
      this.shown.set(FIRST_ROWS);
    }
  }
}
