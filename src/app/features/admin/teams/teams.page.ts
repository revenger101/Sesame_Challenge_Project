import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { TeamsRepository } from '../../../core/data/teams.repository';
import { ExportService, stamp } from '../../../core/export/export.service';
import { compositionIssueLabel } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { checkComposition, type CompositionReport } from '../../../domain/composition';
import { fullName, type DepositStatusDef, type Team } from '../../../domain/models';
import { counted } from '../../../domain/plural';
import { normalizeKey } from '../../../domain/roster-import';
import { MeButtonComponent } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';

type ComplianceFilter = 'all' | 'compliant' | 'incomplete' | 'nonCompliant' | 'noSupervisor' | 'noSheet';

interface TeamRow {
  team: Team;
  report: CompositionReport;
  composition: string;
  sheetComplete: boolean;
}

@Component({
  selector: 'app-teams-admin',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Équipes</ion-title>
        <ion-buttons slot="end">
          <ion-button
            routerLink="/app/admin/teams/auto"
            [disabled]="session.readOnly()"
            title="Affectation automatique des étudiants"
            aria-label="Affectation auto des étudiants"
            ><ion-icon slot="start" name="shuffle-outline" /><span class="btn-label">Affectation auto</span></ion-button
          >
          <ion-button (click)="exportExcel()" title="Exporter en Excel" aria-label="Exporter en Excel"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
          <ion-button
            class="act"
            color="primary"
            fill="solid"
            (click)="create()"
            [disabled]="session.readOnly()"
            title="Créer une équipe"
            aria-label="Créer une équipe"
            ><ion-icon slot="start" name="add-outline" /><span class="btn-label">Créer</span></ion-button
          >
        </ion-buttons>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page stack">
        <div class="filters">
          <ion-searchbar
            placeholder="Équipe, membre, encadrant"
            [debounce]="200"
            [value]="search()"
            (ionInput)="search.set($event.detail.value ?? '')"
          />
          <ion-select
            label="Afficher"
            interface="popover"
            [value]="filter()"
            (ionChange)="filter.set($event.detail.value)"
          >
            <ion-select-option value="all">Toutes</ion-select-option>
            <ion-select-option value="compliant">Conformes</ion-select-option>
            <ion-select-option value="incomplete">Incomplètes</ion-select-option>
            <ion-select-option value="nonCompliant">Non conformes</ion-select-option>
            <ion-select-option value="noSupervisor">Sans encadrant</ion-select-option>
            <ion-select-option value="noSheet">Fiche incomplète</ion-select-option>
          </ion-select>
          <ion-button size="small" fill="outline" (click)="balanceSupervisors()" [disabled]="session.readOnly()">
            <ion-icon slot="start" name="color-wand-outline" />Répartir les encadrants
          </ion-button>
          <span class="filters__count" [class.is-loading]="teams() === undefined"
            >{{ filtered().length === rows().length ? '' : filtered().length + ' / '
            }}{{ rows().length | counted: 'équipe' }}
            @if (studentsWithoutTeam(); as n) {
              · {{ n | counted: 'étudiant' }} sans équipe
            }
          </span>
        </div>

        @if (teams() === undefined) {
          <ion-progress-bar type="indeterminate" />
        } @else if (filtered().length === 0) {
          <div class="empty">
            <ion-icon name="people-outline" />
            {{ rows().length ? 'Aucune équipe ne correspond à ces filtres.' : 'Aucune équipe pour le moment.' }}
          </div>
        } @else {
          <div class="table-wrap">
            <table class="data data--cards">
              <thead>
                <tr>
                  <th>Équipe</th>
                  <th>Composition</th>
                  <th>Conformité</th>
                  <th>Encadrant</th>
                  <th>Dépôt</th>
                  <th>Fiche</th>
                </tr>
              </thead>
              <tbody>
                @for (r of filtered(); track r.team.id) {
                  <tr class="clickable" tabindex="0" (click)="open(r.team)" (keydown.enter)="open(r.team)">
                    <td>
                      <div class="who">
                        <app-avatar [name]="r.team.name" [team]="true" />
                        <div class="who__text">
                          <span class="who__name">{{ r.team.name }}</span>
                          @if (r.team.finalist) {
                            <ion-badge color="tertiary">Finaliste</ion-badge>
                          }
                          @if (r.team.prizeRank) {
                            <ion-badge color="warning">Prix {{ r.team.prizeRank }}</ion-badge>
                          }
                          <div class="small muted">{{ r.team.memberEmails.length | counted: 'membre' }}</div>
                        </div>
                      </div>
                    </td>
                    <td data-label="Composition" [class.td-empty]="!r.composition">{{ r.composition || '—' }}</td>
                    <td data-label="Conformité" [title]="issuesText(r.report)">
                      <ion-badge
                        [color]="r.report.compliant ? 'success' : r.report.incompleteOnly ? 'warning' : 'danger'"
                      >
                        {{ r.report.compliant ? 'Conforme' : r.report.incompleteOnly ? 'Incomplète' : 'Non conforme' }}
                      </ion-badge>
                    </td>
                    <td data-label="Encadrant">
                      @if (r.team.supervisorName) {
                        {{ r.team.supervisorName }}
                      } @else {
                        <span class="soft">À affecter</span>
                      }
                    </td>
                    <td data-label="Dépôt">
                      @if (deposit(r.team.depositStatus); as d) {
                        <ion-badge [color]="d.color">{{ d.label }}</ion-badge>
                      } @else {
                        <span class="soft">—</span>
                      }
                    </td>
                    <td data-label="Fiche projet">
                      @if (r.sheetComplete) {
                        Complète
                      } @else {
                        <ion-badge color="warning">Incomplète</ion-badge>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>
    </ion-content>
  `,
})
export class TeamsAdminPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly repo = inject(TeamsRepository);
  private readonly exporter = inject(ExportService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);

  protected readonly teams = live(this.data.teams$);
  private readonly roster = live(this.data.roster$);
  protected readonly search = signal('');
  protected readonly filter = signal<ComplianceFilter>('all');

  protected readonly rows = computed<TeamRow[]>(() => {
    const e = this.session.edition();
    if (!e) return [];
    const order = e.programs.map((p) => p.id);
    const rank = (p: string) => (order.includes(p) ? order.indexOf(p) : order.length);
    return [...(this.teams() ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((team) => {
        const counts: Record<string, number> = {};
        for (const m of Object.values(team.members)) counts[m.program ?? '?'] = (counts[m.program ?? '?'] ?? 0) + 1;
        const composition = Object.keys(counts)
          .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
          .map((p) => `${counts[p]} ${p}`)
          .join(' + ');
        const s = team.sheet;
        return {
          team,
          report: checkComposition(Object.values(team.members), e.teamRules),
          composition: composition || 'vide',
          sheetComplete: !!(s?.title && s.need && s.solution && s.moodleUrl),
        };
      });
  });

  protected readonly filtered = computed(() => {
    const q = normalizeKey(this.search());
    const f = this.filter();
    return this.rows().filter((r) => {
      if (q) {
        const haystack = normalizeKey(
          [
            r.team.name,
            r.team.supervisorName ?? '',
            ...Object.entries(r.team.members).map(([email, m]) => `${email}${m.firstName}${m.lastName}`),
          ].join(''),
        );
        if (!haystack.includes(q)) return false;
      }
      switch (f) {
        case 'compliant':
          return r.report.compliant;
        case 'incomplete':
          return r.report.incompleteOnly;
        case 'nonCompliant':
          return !r.report.compliant && !r.report.incompleteOnly;
        case 'noSupervisor':
          return !r.team.supervisorEmail;
        case 'noSheet':
          return !r.sheetComplete;
        default:
          return true;
      }
    });
  });

  protected readonly studentsWithoutTeam = computed(() => {
    const ids = new Set((this.teams() ?? []).map((t) => t.id));
    return (this.roster() ?? []).filter(
      (p) => p.active && p.roles.includes('student') && (!p.teamId || !ids.has(p.teamId)),
    ).length;
  });

  protected issuesText(report: CompositionReport): string {
    return report.issues.map(compositionIssueLabel).join(' · ');
  }

  /** A team without a status is at the first one of the list. */
  protected deposit(id: string | null): DepositStatusDef | null {
    const statuses = this.session.edition()?.depositStatuses ?? [];
    return statuses.find((s) => s.id === (id ?? statuses[0]?.id)) ?? null;
  }

  protected open(team: Team): void {
    void this.router.navigate(['/app/admin/teams', team.id]);
  }

  protected async create(): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    const name = await this.ui.prompt({ header: 'Nouvelle équipe', placeholder: 'Nom de l’équipe', required: true });
    if (!name) return;
    const id = await this.ui.busy(() => this.repo.createEmpty(eid, name.slice(0, 60)), { success: 'Équipe créée.' });
    if (id) void this.router.navigate(['/app/admin/teams', id]);
  }

  /** Gives every team without supervisor the least-loaded supervisor (ties by name). */
  protected async balanceSupervisors(): Promise<void> {
    const eid = this.session.editionId();
    const teams = this.teams() ?? [];
    const supervisors = (this.roster() ?? []).filter((p) => p.active && p.roles.includes('supervisor'));
    const without = teams.filter((t) => !t.supervisorEmail).sort((a, b) => a.name.localeCompare(b.name));
    if (!eid || without.length === 0) {
      void this.ui.toast('Toutes les équipes ont un encadrant.');
      return;
    }
    if (supervisors.length === 0) {
      void this.ui.toast('Aucun encadrant dans la liste des personnes.', 'warning');
      return;
    }
    const load = new Map(supervisors.map((s) => [s.email, teams.filter((t) => t.supervisorEmail === s.email).length]));
    const plan = without.map((team) => {
      const pick = [...supervisors].sort(
        (a, b) => load.get(a.email)! - load.get(b.email)! || a.lastName.localeCompare(b.lastName),
      )[0];
      load.set(pick.email, load.get(pick.email)! + 1);
      return { team, supervisor: pick };
    });
    const ok = await this.ui.confirm({
      header: `Affecter ${counted(plan.length, 'équipe')} ?`,
      message: `Répartition équilibrée entre ${counted(supervisors.length, 'encadrant')}. Les équipes déjà encadrées ne changent pas.`,
      confirmText: 'Affecter',
    });
    if (!ok) return;
    await this.ui.busy(
      async () => {
        for (const { team, supervisor } of plan) {
          await this.repo.update(
            eid,
            team,
            { supervisorEmail: supervisor.email, supervisorName: fullName(supervisor) },
            'Répartition automatique',
          );
        }
      },
      { success: 'Encadrants affectés.', message: 'Affectation…' },
    );
  }

  protected async exportExcel(): Promise<void> {
    const e = this.session.edition();
    const teamRows = this.filtered().map((r) => ({
      Équipe: r.team.name,
      Membres: r.team.memberEmails.length,
      Composition: r.composition,
      Conformité: r.report.compliant ? 'Conforme' : r.report.incompleteOnly ? 'Incomplète' : 'Non conforme',
      Problèmes: this.issuesText(r.report),
      Encadrant: r.team.supervisorName ?? '',
      'E-mail encadrant': r.team.supervisorEmail ?? '',
      Dépôt: this.deposit(r.team.depositStatus)?.label ?? '—',
      'Titre du projet': r.team.sheet.title,
      Besoin: r.team.sheet.need,
      Solution: r.team.sheet.solution,
      'Lien Moodle': r.team.sheet.moodleUrl,
      Finaliste: r.team.finalist,
      Prix: r.team.prizeRank
        ? (e?.grading.prizes.find((p) => p.rank === r.team.prizeRank)?.label ?? r.team.prizeRank)
        : '',
    }));
    const memberRows = this.filtered().flatMap((r) =>
      Object.entries(r.team.members).map(([email, m]) => ({
        Équipe: r.team.name,
        Nom: m.lastName,
        Prénom: m.firstName,
        'E-mail': email,
        Formation: m.program ?? '',
      })),
    );
    await this.ui.busy(() =>
      this.exporter.excel(`equipes-${stamp()}`, [
        { name: 'Équipes', rows: teamRows },
        { name: 'Membres', rows: memberRows },
      ]),
    );
  }
}
