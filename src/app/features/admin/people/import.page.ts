import { Component, computed, inject, signal } from '@angular/core';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import { RosterRepository } from '../../../core/data/roster.repository';
import { ExportService } from '../../../core/export/export.service';
import { IMPORT_FIELD_LABELS, importErrorLabel, ROLE_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import type { Role } from '../../../domain/models';
import { buildImportPreview, type ImportField, type ImportPreview } from '../../../domain/roster-import';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

const FIELDS: ImportField[] = ['lastName', 'firstName', 'email', 'program', 'roles'];
const PREVIEW_ROWS = 100;

@Component({
  selector: 'app-import',
  imports: [...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/app/admin/people" /></ion-buttons>
        <ion-title>Importer des personnes</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow stack">
        <div class="panel">
          <h3>1. Préparer le fichier</h3>
          <p class="small">
            Une ligne par personne, avec les colonnes <strong>Nom</strong>, <strong>Prénom</strong>,
            <strong>Adresse institutionnelle</strong>, <strong>Formation</strong> (ex. {{ programIds() }}) et,
            facultatif, <strong>Rôles</strong> (étudiant, encadrant, évaluateur, expert, coordinateur — séparés par des
            virgules ; étudiant par défaut).
          </p>
          <ion-button size="small" fill="outline" (click)="downloadTemplate()"
            ><ion-icon slot="start" name="download-outline" />Télécharger le modèle</ion-button
          >
        </div>

        <div class="panel">
          <h3>2. Choisir le fichier</h3>
          <input type="file" accept=".xlsx,.xls,.csv" (change)="onFile($event)" [disabled]="session.readOnly()" />
          @if (fileName()) {
            <p class="small muted">{{ fileName() }}</p>
          }
        </div>

        @if (preview(); as p) {
          <div class="panel">
            <h3>3. Vérifier</h3>
            <div class="row">
              <ion-chip>{{ p.summary.total }} ligne(s)</ion-chip>
              <ion-chip color="success">{{ p.summary.create }} à créer</ion-chip>
              <ion-chip color="primary">{{ p.summary.update }} à mettre à jour</ion-chip>
              <ion-chip color="medium">{{ p.summary.unchanged }} inchangée(s)</ion-chip>
              <ion-chip [color]="p.summary.invalid ? 'danger' : 'medium'">{{ p.summary.invalid }} en erreur</ion-chip>
            </div>
            <p class="small muted">
              Colonnes reconnues :
              @for (f of fields; track f) {
                {{ fieldLabels[f] }} → {{ p.columns[f] ?? '—' }}{{ $last ? '' : ' · ' }}
              }
            </p>

            @if (p.errors.length > 0) {
              <div class="callout callout--danger">
                Lignes ignorées (corrigez le fichier puis rechargez-le) :
                <ul>
                  @for (err of p.errors.slice(0, 30); track $index) {
                    <li>{{ err.row ? 'Ligne ' + err.row + ' : ' : '' }}{{ errorLabel(err) }}</li>
                  }
                  @if (p.errors.length > 30) {
                    <li>… et {{ p.errors.length - 30 }} autre(s)</li>
                  }
                </ul>
              </div>
            }

            @if (changes().length > 0) {
              <div class="table-wrap">
                <table class="data">
                  <thead>
                    <tr>
                      <th>Ligne</th>
                      <th>Action</th>
                      <th>Nom</th>
                      <th>E-mail</th>
                      <th>Formation</th>
                      <th>Rôles</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of changes().slice(0, previewRows); track r.email) {
                      <tr>
                        <td class="num">{{ r.row }}</td>
                        <td>
                          <ion-badge [color]="r.action === 'create' ? 'success' : 'primary'">{{
                            r.action === 'create' ? 'Création' : 'Mise à jour'
                          }}</ion-badge>
                        </td>
                        <td>{{ r.lastName }} {{ r.firstName }}</td>
                        <td>{{ r.email }}</td>
                        <td>{{ r.program || '—' }}</td>
                        <td>{{ rolesText(r.roles) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (changes().length > previewRows) {
                <p class="muted small">… et {{ changes().length - previewRows }} autre(s) ligne(s).</p>
              }
            }
          </div>

          <div class="panel">
            <h3>4. Importer</h3>
            <ion-item lines="none" class="ion-no-padding">
              <ion-checkbox [checked]="notify()" (ionChange)="notify.set($event.detail.checked)">
                Envoyer un e-mail d’inscription aux nouvelles personnes ({{ p.summary.create }})
              </ion-checkbox>
            </ion-item>
            <p class="muted small">
              Les équipes et les comptes déjà activés sont conservés. Les rôles importés s’ajoutent aux rôles existants.
            </p>
            <div class="form-actions">
              <ion-button (click)="apply()" [disabled]="changes().length === 0 || session.readOnly()">
                <ion-icon slot="start" name="checkmark-outline" />Importer {{ changes().length }} ligne(s)
              </ion-button>
            </div>
          </div>
        }
      </div>
    </ion-content>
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
    const ok = await this.ui.confirm({ header: `Importer ${rows.length} ligne(s) ?`, confirmText: 'Importer' });
    if (!ok) return;
    const result = await this.ui.busy(
      async () => {
        const r = await this.roster.importRows(eid, rows, this.existingMap(), this.teams() ?? []);
        const created = rows.filter((x) => x.action === 'create').map((x) => x.email);
        if (this.notify() && created.length > 0) {
          await this.editions.broadcast(eid, {
            toEmails: created,
            title: `Inscription : ${edition.name}`,
            body: 'Vous êtes inscrit(e) au Challenge d’Entreprendre. Créez votre compte dans l’application avec cette adresse e-mail pour accéder à votre espace.',
            kind: 'broadcast',
            link: '/auth/register',
          });
        }
        return r;
      },
      { message: 'Import en cours…' },
    );
    if (result) {
      void this.ui.success(`${result.created} personne(s) créée(s), ${result.updated} mise(s) à jour.`);
      this.rawRows.set(null);
      this.fileName.set('');
    }
  }
}
