import { Component, computed, inject, signal } from '@angular/core';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EvaluationsRepository } from '../../../core/data/evaluations.repository';
import { TeamsRepository } from '../../../core/data/teams.repository';
import { ExportService, stamp, type Cell } from '../../../core/export/export.service';
import { RESULT_ISSUE_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { computeResults, rankTeams, type ResultIssue } from '../../../domain/grading';
import type { StudentResult, Team } from '../../../domain/models';
import { normalizeKey } from '../../../domain/roster-import';
import { mean } from '../../../domain/stats';
import { formatGrade } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

type View = 'preview' | 'published' | 'ranking';

/** Fields that matter when comparing a computed result to the published one. */
function signature(r: StudentResult): string {
  return JSON.stringify([
    r.teamId,
    r.weekGrades,
    r.weekAvg,
    r.juryGrade,
    r.finalBeforeBonus,
    r.bonus,
    r.final,
    r.status,
    [...r.issues].sort(),
  ]);
}

@Component({
  selector: 'app-results',
  imports: [...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-menu-button /></ion-buttons>
        <ion-title>Résultats</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="exportExcel()" title="Exporter en Excel"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
          <ion-button (click)="exportPdf()" title="Exporter en PDF"
            ><ion-icon slot="icon-only" name="document-text-outline"
          /></ion-button>
        </ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [value]="view()" (ionChange)="view.set($any($event.detail.value))">
          <ion-segment-button value="preview">Calcul en direct</ion-segment-button>
          <ion-segment-button value="published">Publiés ({{ (published() ?? []).length }})</ion-segment-button>
          <ion-segment-button value="ranking">Classement et prix</ion-segment-button>
        </ion-segment>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page stack">
        @if (loading()) {
          <ion-progress-bar type="indeterminate" />
        } @else {
          <div class="panel row row--between">
            <div class="row">
              <ion-chip color="primary">{{ preview().length }} étudiant(s)</ion-chip>
              <ion-chip color="success">{{ completeCount() }} complet(s)</ion-chip>
              <ion-chip [color]="preview().length - completeCount() ? 'warning' : 'medium'"
                >{{ preview().length - completeCount() }} incomplet(s)</ion-chip
              >
              <ion-chip color="tertiary">Moyenne {{ average() | grade: decimals() }}</ion-chip>
              @if (!everPublished()) {
                <ion-chip color="medium"><ion-icon name="cloud-offline-outline" />Jamais publié</ion-chip>
              } @else if (changes() > 0) {
                <ion-chip color="danger"
                  ><ion-icon name="sync-outline" />{{ changes() }} changement(s) non publié(s)</ion-chip
                >
              } @else {
                <ion-chip color="success"><ion-icon name="cloud-done-outline" />Publication à jour</ion-chip>
              }
            </div>
            <ion-button
              (click)="publish()"
              [disabled]="session.readOnly() || preview().length === 0 || changes() === 0"
            >
              <ion-icon slot="start" name="send-outline" />Publier
            </ion-button>
          </div>

          @if (issueCounts().length > 0 && view() !== 'ranking') {
            <div class="row">
              @for (i of issueCounts(); track i.code) {
                <ion-chip [outline]="issueFilter() !== i.code" color="warning" (click)="toggleIssue(i.code)"
                  >{{ issueLabels[i.code] }} : {{ i.count }}</ion-chip
                >
              }
            </div>
          }

          @if (view() === 'ranking') {
            <div class="row row--between">
              <p class="small muted ion-no-margin">
                Classement indicatif par note de groupe du mini-jury (validée), puis de la semaine. Le bonus de prix
                s’ajoute à la note finale de chaque membre (plafonnée à {{ maxGrade() }}).
              </p>
              <ion-button fill="outline" size="small" (click)="markTopFinalists()" [disabled]="session.readOnly()">
                Marquer les {{ finalistsCount() }} premières finalistes
              </ion-button>
            </div>
            <div class="table-wrap">
              <table class="data">
                <thead>
                  <tr>
                    <th class="num">#</th>
                    <th>Équipe</th>
                    <th class="num">Mini-jury (groupe)</th>
                    <th class="num">Semaine (groupe)</th>
                    <th class="num">Jurys validés</th>
                    <th>Finaliste</th>
                    <th>Prix</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of ranking(); track r.teamId; let i = $index) {
                    @let team = teamById().get(r.teamId);
                    <tr>
                      <td class="num">{{ i + 1 }}</td>
                      <td>
                        <a [routerLink]="['/app/admin/teams', r.teamId]">{{ r.teamName }}</a>
                      </td>
                      <td class="num">{{ r.juryGroup | grade: decimals() }}</td>
                      <td class="num">{{ r.weekGroup | grade: decimals() }}</td>
                      <td class="num">{{ r.validatedJury }}</td>
                      <td>
                        @if (team) {
                          <ion-toggle
                            [checked]="team.finalist"
                            [disabled]="session.readOnly()"
                            (ionChange)="setFinalist(team, $event.detail.checked)"
                            aria-label="Finaliste"
                          />
                        }
                      </td>
                      <td>
                        @if (team) {
                          <ion-select
                            interface="popover"
                            [value]="team.prizeRank"
                            [disabled]="session.readOnly()"
                            (ionChange)="setPrize(team, $event.detail.value)"
                            aria-label="Prix"
                          >
                            <ion-select-option [value]="null">—</ion-select-option>
                            @for (p of prizes(); track p.rank) {
                              <ion-select-option [value]="p.rank">{{ p.label }} (+{{ p.bonus }})</ion-select-option>
                            }
                          </ion-select>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <div class="row">
              <ion-searchbar
                placeholder="Nom, e-mail ou équipe"
                [debounce]="200"
                [value]="search()"
                (ionInput)="search.set($event.detail.value ?? '')"
                style="max-width: 360px"
              />
              <ion-select
                label="Formation"
                interface="popover"
                [value]="programFilter()"
                (ionChange)="programFilter.set($event.detail.value)"
              >
                <ion-select-option value="">Toutes</ion-select-option>
                @for (p of programs(); track p.id) {
                  <ion-select-option [value]="p.id">{{ p.id }}</ion-select-option>
                }
              </ion-select>
              <ion-select
                label="Statut"
                interface="popover"
                [value]="statusFilter()"
                (ionChange)="statusFilter.set($event.detail.value)"
              >
                <ion-select-option value="">Tous</ion-select-option>
                <ion-select-option value="complete">Complets</ion-select-option>
                <ion-select-option value="incomplete">Incomplets</ion-select-option>
              </ion-select>
              <span class="small muted">{{ rows().length }} ligne(s)</span>
            </div>
            @if (rows().length === 0) {
              <div class="empty">
                <ion-icon name="ribbon-outline" />
                {{
                  view() === 'published'
                    ? 'Aucun résultat publié.'
                    : 'Aucun résultat : affectez des équipes et validez des évaluations.'
                }}
              </div>
            } @else {
              <div class="table-wrap">
                <table class="data">
                  <thead>
                    <tr>
                      <th>Nom</th>
                      <th>Formation</th>
                      <th>Équipe</th>
                      <th class="num">Semaine</th>
                      <th class="num">Mini-jury</th>
                      <th class="num">Avant bonus</th>
                      <th class="num">Bonus</th>
                      <th class="num">Finale</th>
                      <th>Statut</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of rows(); track r.email) {
                      <tr>
                        <td class="nowrap">
                          {{ r.lastName }} {{ r.firstName }}
                          <div class="small muted">{{ r.email }}</div>
                        </td>
                        <td>{{ r.program || '—' }}</td>
                        <td>{{ r.teamName }}</td>
                        <td class="num" [title]="weekDetail(r)">{{ r.weekAvg | grade: decimals() }}</td>
                        <td class="num">{{ r.juryGrade | grade: decimals() }}</td>
                        <td class="num">{{ r.finalBeforeBonus | grade: decimals() }}</td>
                        <td class="num">{{ r.bonus ? '+' + r.bonus : '—' }}</td>
                        <td class="num">
                          <strong>{{ r.final | grade: decimals() }}</strong>
                        </td>
                        <td>
                          <ion-badge [color]="r.status === 'complete' ? 'success' : 'warning'">{{
                            r.status === 'complete' ? 'Complet' : 'Incomplet'
                          }}</ion-badge>
                          @if (r.issues.length) {
                            <div class="small muted">{{ issuesText(r) }}</div>
                          }
                          @if (view() === 'preview' && everPublished() && isChanged(r)) {
                            <div class="small"><ion-icon name="sync-outline" /> modifié depuis la publication</div>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
        }
      </div>
    </ion-content>
  `,
})
export class ResultsPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly repo = inject(EvaluationsRepository);
  private readonly teamsRepo = inject(TeamsRepository);
  private readonly exporter = inject(ExportService);
  private readonly ui = inject(UiService);

  protected readonly issueLabels = RESULT_ISSUE_LABELS;

  private readonly teams = live(this.data.teams$);
  private readonly evaluations = live(this.data.evaluations$);
  protected readonly published = live(this.data.results$);

  protected readonly view = signal<View>('preview');
  protected readonly search = signal('');
  protected readonly programFilter = signal('');
  protected readonly statusFilter = signal<'' | 'complete' | 'incomplete'>('');
  protected readonly issueFilter = signal<ResultIssue | null>(null);

  protected readonly loading = computed(
    () => this.teams() === undefined || this.evaluations() === undefined || this.published() === undefined,
  );
  private readonly grading = computed(() => this.session.edition()?.grading ?? null);
  protected readonly decimals = computed(() => this.grading()?.decimals ?? 2);
  protected readonly maxGrade = computed(() => this.grading()?.maxGrade ?? 20);
  protected readonly prizes = computed(() => [...(this.grading()?.prizes ?? [])].sort((a, b) => a.rank - b.rank));
  protected readonly programs = computed(() => this.session.edition()?.programs ?? []);
  protected readonly finalistsCount = computed(() => this.session.edition()?.finalistsCount ?? 0);
  protected readonly teamById = computed(() => new Map((this.teams() ?? []).map((t) => [t.id, t])));

  protected readonly preview = computed<StudentResult[]>(() => {
    const g = this.grading();
    if (!g || this.loading()) return [];
    return computeResults(this.teams() ?? [], this.evaluations() ?? [], g).sort(
      (a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName),
    );
  });

  private readonly publishedByEmail = computed(
    () => new Map((this.published() ?? []).map((r) => [r.email, signature(r)])),
  );

  /** Before the first publication every row "differs": show "never published" instead. */
  protected readonly everPublished = computed(() => (this.published() ?? []).length > 0);

  /** Students whose computed result differs from the published one, plus removed students. */
  protected readonly changes = computed(() => {
    const published = this.publishedByEmail();
    const preview = this.preview();
    const keep = new Set(preview.map((r) => r.email));
    const changed = preview.filter((r) => published.get(r.email) !== signature(r)).length;
    const removed = [...published.keys()].filter((email) => !keep.has(email)).length;
    return changed + removed;
  });

  protected readonly completeCount = computed(() => this.preview().filter((r) => r.status === 'complete').length);
  protected readonly average = computed(() => mean(this.preview().flatMap((r) => (r.final === null ? [] : [r.final]))));

  protected readonly issueCounts = computed(() => {
    const source = this.view() === 'published' ? (this.published() ?? []) : this.preview();
    const counts = new Map<ResultIssue, number>();
    for (const r of source) for (const i of r.issues as ResultIssue[]) counts.set(i, (counts.get(i) ?? 0) + 1);
    return [...counts.entries()].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count);
  });

  protected readonly rows = computed(() => {
    const source =
      this.view() === 'published'
        ? [...(this.published() ?? [])].sort((a, b) => a.lastName.localeCompare(b.lastName))
        : this.preview();
    const q = normalizeKey(this.search());
    const program = this.programFilter();
    const status = this.statusFilter();
    const issue = this.issueFilter();
    return source.filter(
      (r) =>
        (!q || normalizeKey(`${r.lastName}${r.firstName}${r.email}${r.teamName}`).includes(q)) &&
        (!program || r.program === program) &&
        (!status || r.status === status) &&
        (!issue || r.issues.includes(issue)),
    );
  });

  protected readonly ranking = computed(() => {
    const g = this.grading();
    if (!g) return [];
    const teams = (this.teams() ?? []).filter((t) => t.memberEmails.length > 0);
    return rankTeams(teams, this.evaluations() ?? [], g);
  });

  protected toggleIssue(code: ResultIssue): void {
    this.issueFilter.update((c) => (c === code ? null : code));
  }

  protected isChanged(r: StudentResult): boolean {
    return this.publishedByEmail().get(r.email) !== signature(r);
  }

  protected issuesText(r: StudentResult): string {
    return r.issues.map((i) => RESULT_ISSUE_LABELS[i as ResultIssue] ?? i).join(' · ');
  }

  protected weekDetail(r: StudentResult): string {
    return r.weekGrades.length
      ? `Notes de semaine : ${r.weekGrades.map((g) => formatGrade(g, this.decimals())).join(' ; ')}`
      : 'Aucune note de semaine';
  }

  // ── Publication ────────────────────────────────────────────────────────

  protected async publish(): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    const preview = this.preview();
    const incomplete = preview.length - this.completeCount();
    const ok = await this.ui.confirm({
      header: `Publier ${preview.length} résultat(s) ?`,
      message: incomplete
        ? `${incomplete} résultat(s) sont incomplets (évaluations manquantes ou non validées) et seront publiés comme tels.`
        : 'Tous les résultats sont complets.',
      confirmText: 'Publier',
    });
    if (!ok) return;
    await this.ui.busy(() => this.repo.publishResults(eid, preview, this.published() ?? []), {
      message: 'Publication…',
      success: 'Résultats publiés.',
    });
  }

  // ── Finalists and prizes ───────────────────────────────────────────────

  protected async setFinalist(team: Team, finalist: boolean): Promise<void> {
    const eid = this.session.editionId();
    if (!eid || team.finalist === finalist) return;
    await this.ui.busy(() => this.teamsRepo.update(eid, team, { finalist }, 'Sélection des finalistes'));
  }

  protected async setPrize(team: Team, prizeRank: number | null): Promise<void> {
    const eid = this.session.editionId();
    if (!eid || team.prizeRank === prizeRank) return;
    const holder =
      prizeRank === null ? null : (this.teams() ?? []).find((t) => t.id !== team.id && t.prizeRank === prizeRank);
    if (holder) {
      const label = this.prizes().find((p) => p.rank === prizeRank)?.label ?? `rang ${prizeRank}`;
      const ok = await this.ui.confirm({
        header: `${label} déjà attribué`,
        message: `Le retirer à « ${holder.name} » pour l’attribuer à « ${team.name} » ?`,
        confirmText: 'Réattribuer',
      });
      if (!ok) return;
    }
    await this.ui.busy(async () => {
      if (holder) await this.teamsRepo.update(eid, holder, { prizeRank: null }, `Prix réattribué à « ${team.name} »`);
      await this.teamsRepo.update(
        eid,
        team,
        { prizeRank, ...(prizeRank !== null && !team.finalist ? { finalist: true } : {}) },
        'Attribution des prix',
      );
    });
  }

  protected async markTopFinalists(): Promise<void> {
    const eid = this.session.editionId();
    const n = this.finalistsCount();
    if (!eid) return;
    const top = new Set(
      this.ranking()
        .slice(0, n)
        .map((r) => r.teamId),
    );
    const changes = (this.teams() ?? []).filter((t) => t.finalist !== top.has(t.id));
    if (changes.length === 0) {
      void this.ui.toast('Les finalistes correspondent déjà au classement.');
      return;
    }
    const ok = await this.ui.confirm({
      header: `Marquer les ${n} premières équipes finalistes ?`,
      message: `${changes.length} équipe(s) changent de statut. Les prix déjà attribués ne changent pas.`,
      confirmText: 'Appliquer',
    });
    if (!ok) return;
    await this.ui.busy(
      async () => {
        for (const t of changes)
          await this.teamsRepo.update(eid, t, { finalist: top.has(t.id) }, `Finalistes : ${n} premières du classement`);
      },
      { success: 'Finalistes mis à jour.' },
    );
  }

  // ── Exports ────────────────────────────────────────────────────────────

  private exportRows(): Record<string, Cell>[] {
    return this.rows().map((r) => ({
      Nom: r.lastName,
      Prénom: r.firstName,
      'Adresse institutionnelle': r.email,
      Formation: r.program ?? '',
      Équipe: r.teamName,
      'Notes de semaine': r.weekGrades.join(' ; '),
      'Moyenne semaine': r.weekAvg,
      'Mini-jury': r.juryGrade,
      'Avant bonus': r.finalBeforeBonus,
      Bonus: r.bonus,
      'Note finale': r.final,
      Statut: r.status === 'complete' ? 'Complet' : 'Incomplet',
      Problèmes: this.issuesText(r),
    }));
  }

  protected async exportExcel(): Promise<void> {
    const ranking = this.ranking().map((r, i) => {
      const team = this.teamById().get(r.teamId);
      return {
        Rang: i + 1,
        Équipe: r.teamName,
        'Mini-jury (groupe)': r.juryGroup,
        'Semaine (groupe)': r.weekGroup,
        'Jurys validés': r.validatedJury,
        Finaliste: !!team?.finalist,
        Prix: this.prizes().find((p) => p.rank === team?.prizeRank)?.label ?? '',
      };
    });
    const label = this.view() === 'published' ? 'publies' : 'calcul';
    await this.ui.busy(() =>
      this.exporter.excel(`resultats-${label}-${stamp()}`, [
        { name: 'Résultats', rows: this.exportRows() },
        { name: 'Classement des équipes', rows: ranking },
      ]),
    );
  }

  protected async exportPdf(): Promise<void> {
    const d = this.decimals();
    const g = (v: number | null) => formatGrade(v, d);
    const e = this.session.edition();
    await this.ui.busy(() =>
      this.exporter.pdf(`resultats-${stamp()}`, {
        title: `Résultats — ${e?.name ?? ''}`,
        subtitle: this.view() === 'published' ? 'Résultats publiés' : 'Calcul en direct (non publié)',
        landscape: true,
        sections: [
          {
            head: ['Nom', 'Prénom', 'Formation', 'Équipe', 'Semaine', 'Mini-jury', 'Bonus', 'Finale', 'Statut'],
            body: this.rows().map((r) => [
              r.lastName,
              r.firstName,
              r.program ?? '',
              r.teamName,
              g(r.weekAvg),
              g(r.juryGrade),
              r.bonus ? `+${r.bonus}` : '',
              g(r.final),
              r.status === 'complete' ? 'Complet' : 'Incomplet',
            ]),
          },
        ],
      }),
    );
  }
}
