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
import { wideScreen } from '../../../shared/viewport';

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
          <ion-button (click)="openMenu()" aria-label="Plus d’actions sur les équipes"
            ><ion-icon slot="icon-only" name="ellipsis-horizontal"
          /></ion-button>
          <app-me-button />
        </ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page">
        <p class="ds-lead" [class.is-loading]="teams() === undefined">
          {{ rows().length | counted: 'équipe' }} · {{ studentsInTeams() | counted: 'étudiant' }}
        </p>

        @if (studentsWithoutTeam(); as n) {
          @if (session.readOnly()) {
            <p class="ds-note">
              <ion-icon name="warning-outline" aria-hidden="true" />{{ n | counted: 'étudiant' }} sans équipe
            </p>
          } @else {
            <a class="ds-card ds-card--link ds-callout" routerLink="/app/admin/teams/auto">
              <span class="ds-row__icon ds-row__icon--warning"
                ><ion-icon name="person-remove-outline" aria-hidden="true"
              /></span>
              <span class="ds-row__main">
                <span class="ds-row__title">{{ n | counted: 'étudiant' }} sans équipe</span>
                <span class="ds-row__sub">Les répartir automatiquement</span>
              </span>
              <ion-icon class="ds-chev" name="chevron-forward-outline" aria-hidden="true" />
            </a>
          }
        }

        <ion-searchbar
          class="ds-search"
          placeholder="Équipe, membre, encadrant"
          aria-label="Chercher une équipe, un membre ou un encadrant"
          [debounce]="200"
          [value]="search()"
          (ionInput)="search.set($event.detail.value ?? '')"
        />
        <div class="ds-chips" role="group" aria-label="Filtrer les équipes">
          @for (f of filters(); track f.value) {
            <button
              type="button"
              class="ds-chip"
              [attr.aria-pressed]="filter() === f.value"
              (click)="filter.set(f.value)"
            >
              {{ f.label }} <span class="ds-chip__count">{{ f.count }}</span>
            </button>
          }
        </div>
        @if (search() && teams() !== undefined) {
          <p class="ds-small ds-muted" role="status">{{ filtered().length | counted: 'équipe' }} trouvée(s)</p>
        }

        @if (teams() === undefined) {
          <ion-progress-bar type="indeterminate" />
        } @else if (filtered().length === 0) {
          <div class="ds-card ds-empty">
            <div class="ds-empty__ill"><ion-icon name="people-outline" aria-hidden="true" /></div>
            <h3>{{ rows().length ? 'Aucune équipe trouvée' : 'Aucune équipe pour le moment' }}</h3>
            <p>
              {{
                rows().length
                  ? 'Changez la recherche ou le filtre.'
                  : 'Les étudiants créent leurs équipes pendant les inscriptions.'
              }}
            </p>
          </div>
        } @else if (!wide()) {
          <ul class="ds-list">
            @for (r of filtered(); track r.team.id) {
              <li>
                <a class="ds-row" [routerLink]="['/app/admin/teams', r.team.id]">
                  <app-avatar [name]="r.team.name" [team]="true" />
                  <span class="ds-row__main">
                    <span class="ds-row__title"
                      >{{ r.team.name }}
                      @if (r.team.finalist) {
                        <span class="ds-badge ds-badge--info">Finaliste</span>
                      }
                    </span>
                    <span class="ds-row__sub"
                      >{{ r.composition }} ·
                      @if (r.team.supervisorName) {
                        {{ r.team.supervisorName }}
                      } @else {
                        <span class="ds-warn-text">sans encadrant</span>
                      }
                      @if (!r.sheetComplete) {
                        · <span class="ds-warn-text">fiche incomplète</span>
                      }
                    </span>
                  </span>
                  <span [class]="'ds-badge ' + complianceClass(r.report)">{{ complianceLabel(r.report) }}</span>
                </a>
              </li>
            }
          </ul>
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
                      <span [class]="'ds-badge ' + complianceClass(r.report)">{{ complianceLabel(r.report) }}</span>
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
        <div class="ds-fab-space"></div>
      </div>

      @if (!session.readOnly()) {
        <ion-fab slot="fixed" vertical="bottom" horizontal="end">
          <button type="button" class="ds-fab" (click)="create()">
            <ion-icon name="add-outline" aria-hidden="true" />Créer
          </button>
        </ion-fab>
      }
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
  protected readonly wide = wideScreen();

  private matches(r: TeamRow, f: ComplianceFilter): boolean {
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
  }

  /** Filter chips with their counts; « Toutes » always, the others when they have teams. */
  protected readonly filters = computed(() => {
    const rows = this.rows();
    const defs: { value: ComplianceFilter; label: string }[] = [
      { value: 'all', label: 'Toutes' },
      { value: 'noSupervisor', label: 'Sans encadrant' },
      { value: 'noSheet', label: 'Fiche incomplète' },
      { value: 'incomplete', label: 'Incomplètes' },
      { value: 'nonCompliant', label: 'Non conformes' },
      { value: 'compliant', label: 'Conformes' },
    ];
    return defs
      .map((d) => ({ ...d, count: rows.filter((r) => this.matches(r, d.value)).length }))
      .filter((d) => d.value === 'all' || d.count > 0 || d.value === this.filter());
  });

  protected complianceLabel(r: CompositionReport): string {
    return r.compliant ? 'Conforme' : r.incompleteOnly ? 'Incomplète' : 'Non conforme';
  }

  protected complianceClass(r: CompositionReport): string {
    return r.compliant ? 'ds-badge--ok' : r.incompleteOnly ? 'ds-badge--warn' : 'ds-badge--danger';
  }

  protected readonly studentsInTeams = computed(() =>
    (this.teams() ?? []).reduce((n, t) => n + t.memberEmails.length, 0),
  );

  protected async openMenu(): Promise<void> {
    const ro = this.session.readOnly();
    const choice = await this.ui.menu({
      header: 'Équipes',
      items: [
        ...(ro
          ? []
          : [
              { value: 'auto' as const, label: 'Affectation automatique des étudiants', icon: 'shuffle-outline' },
              { value: 'balance' as const, label: 'Répartir les encadrants', icon: 'color-wand-outline' },
            ]),
        { value: 'excel' as const, label: 'Exporter en Excel', icon: 'download-outline' },
      ],
    });
    if (choice === 'auto') await this.router.navigateByUrl('/app/admin/teams/auto');
    else if (choice === 'balance') await this.balanceSupervisors();
    else if (choice === 'excel') await this.exportExcel();
  }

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
      return this.matches(r, f);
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
