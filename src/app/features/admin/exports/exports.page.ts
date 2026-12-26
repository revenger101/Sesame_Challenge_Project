import { Component, computed, inject } from '@angular/core';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import {
  attendanceSheets,
  auditSheet,
  evaluationsSheet,
  membersSheet,
  peopleSheet,
  resultsSheet,
  scoresSheet,
  slotsSheet,
  teamsSheet,
  workshopsSheet,
} from '../../../core/export/export-sheets';
import { ExportService, stamp, type SheetSpec } from '../../../core/export/export.service';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import type { Edition } from '../../../domain/models';
import { counted } from '../../../domain/plural';
import { MeButtonComponent } from '../../../shared/ds';
import { formatGrade } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

type ExportId =
  'people' | 'teams' | 'workshops' | 'slots' | 'attendance' | 'evaluations' | 'scores' | 'results' | 'audit';

interface ExportDef {
  id: ExportId;
  icon: string;
  title: string;
  description: string;
  pdf?: boolean;
}

const EXPORTS: readonly ExportDef[] = [
  {
    id: 'people',
    icon: 'people-outline',
    title: 'Personnes',
    description: 'Liste de l’édition : rôles, formation, équipe, activation du compte.',
  },
  {
    id: 'teams',
    icon: 'layers-outline',
    title: 'Équipes et membres',
    description: 'Composition, encadrant, fiche projet, dépôt Moodle, finalistes et prix.',
    pdf: true,
  },
  {
    id: 'workshops',
    icon: 'calendar-outline',
    title: 'Ateliers',
    description: 'Planning complet avec publics et salles.',
  },
  {
    id: 'slots',
    icon: 'briefcase-outline',
    title: 'Créneaux et rendez-vous',
    description: 'Disponibilités des experts TSP et réservations des équipes.',
  },
  {
    id: 'attendance',
    icon: 'clipboard-outline',
    title: 'Présences',
    description: 'Assiduité par étudiant et détail par activité.',
  },
  {
    id: 'evaluations',
    icon: 'checkmark-circle-outline',
    title: 'Évaluations',
    description: 'Affectations, horaires, statuts et validations.',
  },
  {
    id: 'scores',
    icon: 'stats-chart-outline',
    title: 'Notes détaillées',
    description: 'Chaque critère, chaque étudiant, chaque évaluation : le fichier de délibération.',
  },
  {
    id: 'results',
    icon: 'ribbon-outline',
    title: 'Résultats publiés',
    description: 'Notes finales telles que publiées.',
    pdf: true,
  },
  {
    id: 'audit',
    icon: 'shield-checkmark-outline',
    title: 'Journal d’audit',
    description: 'Toutes les modifications tracées (5 000 dernières).',
  },
];

@Component({
  selector: 'app-exports',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Exports</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow stack">
        <div class="panel intro-row">
          <div>
            <h2>Export complet</h2>
            <p class="hint">
              Un classeur Excel avec toutes les feuilles ci-dessous, sauf le journal. Les indicateurs s’exportent depuis
              le <a routerLink="/app/admin/dashboard">tableau de bord</a>, en Excel et en PDF.
            </p>
          </div>
          <ion-button (click)="exportAll()" [disabled]="!ready()"
            ><ion-icon slot="start" name="download-outline" />Tout exporter</ion-button
          >
        </div>

        <ion-list lines="full" class="panel ion-no-padding">
          @for (x of exports; track x.id) {
            <ion-item>
              <ion-icon slot="start" [name]="x.icon" aria-hidden="true" />
              <div class="item-flex">
                <ion-label class="ion-text-wrap">
                  <h3>{{ x.title }}</h3>
                  <p>{{ x.description }}</p>
                </ion-label>
                <div class="item-flex__side">
                  <ion-button
                    fill="outline"
                    size="small"
                    (click)="exportOne(x.id)"
                    [disabled]="!ready()"
                    [attr.aria-label]="x.title + ' en Excel'"
                    >Excel</ion-button
                  >
                  @if (x.pdf) {
                    <ion-button
                      fill="outline"
                      size="small"
                      (click)="exportPdf(x.id)"
                      [disabled]="!ready()"
                      [attr.aria-label]="x.title + ' en PDF'"
                      >PDF</ion-button
                    >
                  }
                </div>
              </div>
            </ion-item>
          }
        </ion-list>
        @if (!ready()) {
          <ion-progress-bar type="indeterminate" />
        }
      </div>
    </ion-content>
  `,
})
export class ExportsPage {
  private readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly editions = inject(EditionsRepository);
  private readonly exporter = inject(ExportService);
  private readonly ui = inject(UiService);

  protected readonly exports = EXPORTS;

  private readonly roster = live(this.data.roster$);
  private readonly teams = live(this.data.teams$);
  private readonly workshops = live(this.data.workshops$);
  private readonly slots = live(this.data.slots$);
  private readonly bookings = live(this.data.bookings$);
  private readonly attendance = live(this.data.attendance$);
  private readonly evaluations = live(this.data.evaluations$);
  private readonly results = live(this.data.results$);

  protected readonly ready = computed(
    () =>
      !!this.session.edition() &&
      [
        this.roster(),
        this.teams(),
        this.workshops(),
        this.slots(),
        this.bookings(),
        this.attendance(),
        this.evaluations(),
        this.results(),
      ].every((v) => v !== undefined),
  );

  private async sheets(id: ExportId, e: Edition): Promise<SheetSpec[]> {
    const roster = this.roster() ?? [];
    const teams = this.teams() ?? [];
    switch (id) {
      case 'people':
        return [peopleSheet(roster, teams)];
      case 'teams':
        return [teamsSheet(teams, e), membersSheet(teams)];
      case 'workshops':
        return [workshopsSheet(this.workshops() ?? [], teams)];
      case 'slots':
        return [slotsSheet(this.slots() ?? [], this.bookings() ?? [])];
      case 'attendance':
        return attendanceSheets(this.attendance() ?? [], roster, teams);
      case 'evaluations':
        return [evaluationsSheet(this.evaluations() ?? [])];
      case 'scores':
        return [scoresSheet(this.evaluations() ?? [], e)];
      case 'results':
        return [resultsSheet(this.results() ?? [])];
      case 'audit':
        return [auditSheet(await this.editions.getAudit(e.id, 5000))];
    }
  }

  protected async exportOne(id: ExportId): Promise<void> {
    const e = this.session.edition();
    if (!e) return;
    await this.ui.busy(async () => this.exporter.excel(`${id}-${e.id}-${stamp()}`, await this.sheets(id, e)), {
      message: 'Préparation du fichier…',
    });
  }

  protected async exportAll(): Promise<void> {
    const e = this.session.edition();
    if (!e) return;
    const ids: ExportId[] = ['people', 'teams', 'workshops', 'slots', 'attendance', 'evaluations', 'scores', 'results'];
    await this.ui.busy(
      async () => {
        const sheets = (await Promise.all(ids.map((id) => this.sheets(id, e)))).flat();
        await this.exporter.excel(`challenge-${e.id}-complet-${stamp()}`, sheets);
      },
      { message: 'Préparation du classeur…' },
    );
  }

  protected async exportPdf(id: ExportId): Promise<void> {
    const e = this.session.edition();
    if (!e) return;
    const decimals = e.grading.decimals;
    if (id === 'teams') {
      const teams = [...(this.teams() ?? [])].sort((a, b) => a.name.localeCompare(b.name));
      await this.ui.busy(() =>
        this.exporter.pdf(`equipes-${e.id}-${stamp()}`, {
          title: `Équipes — ${e.name}`,
          subtitle: counted(teams.length, 'équipe'),
          sections: teams.map((t) => ({
            heading: t.sheet.title ? `${t.name} — ${t.sheet.title}` : t.name,
            note: t.supervisorName ? `Encadrant : ${t.supervisorName}` : 'Sans encadrant',
            head: ['Nom', 'Prénom', 'Formation', 'Adresse institutionnelle'],
            body: Object.entries(t.members)
              .sort(([, a], [, b]) => a.lastName.localeCompare(b.lastName))
              .map(([email, m]) => [m.lastName, m.firstName, m.program ?? '', email]),
          })),
        }),
      );
    } else if (id === 'results') {
      const results = [...(this.results() ?? [])].sort(
        (a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName),
      );
      await this.ui.busy(() =>
        this.exporter.pdf(`resultats-${e.id}-${stamp()}`, {
          title: `Résultats — ${e.name}`,
          subtitle: counted(results.length, 'étudiant'),
          landscape: true,
          sections: [
            {
              head: ['Nom', 'Prénom', 'Formation', 'Équipe', 'Semaine', 'Mini-jury', 'Bonus', 'Finale', 'Statut'],
              body: results.map((r) => [
                r.lastName,
                r.firstName,
                r.program ?? '',
                r.teamName,
                formatGrade(r.weekAvg, decimals),
                formatGrade(r.juryGrade, decimals),
                r.bonus ? `+${r.bonus}` : '',
                formatGrade(r.final, decimals),
                r.status === 'complete' ? 'Complet' : 'Incomplet',
              ]),
            },
          ],
        }),
      );
    }
  }
}
