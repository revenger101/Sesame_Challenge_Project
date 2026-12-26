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
import { counted } from '../../../domain/plural';
import { normalizeKey } from '../../../domain/roster-import';
import { mean } from '../../../domain/stats';
import { DS } from '../../../shared/ds';
import { formatGrade } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';
import { wideScreen } from '../../../shared/viewport';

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
  imports: [...DS, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <app-plus-back />
        <ion-title>Résultats</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="openExports()" aria-label="Exporter les résultats"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
          <app-me-button />
        </ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page">
        @if (loading()) {
          <ion-skeleton-text animated style="height: 200px; border-radius: 18px" />
        } @else {
          <p class="ds-lead">
            Calcul en direct · {{ preview().length | counted: 'étudiant' }} · {{ completeCount() }} complet{{
              completeCount() > 1 ? 's' : ''
            }}
          </p>

          <section class="ds-card ds-card--pad ds-publish">
            <span
              class="ds-row__icon"
              [class.ds-row__icon--warning]="everPublished() && changes() > 0"
              [class.ds-row__icon--ok]="everPublished() && changes() === 0"
              ><ion-icon
                [name]="
                  !everPublished() ? 'cloud-offline-outline' : changes() > 0 ? 'sync-outline' : 'cloud-done-outline'
                "
                aria-hidden="true"
            /></span>
            <span class="ds-row__main">
              @if (!everPublished()) {
                <span class="ds-row__title">Jamais publié</span>
                <span class="ds-row__sub">Visible seulement par la coordination</span>
              } @else if (changes() > 0) {
                <span class="ds-row__title">{{
                  changes() | counted: 'changement non publié' : 'changements non publiés'
                }}</span>
                <span class="ds-row__sub">Les étudiants voient encore l’ancienne version</span>
              } @else {
                <span class="ds-row__title">Publication à jour</span>
                <span class="ds-row__sub">Les étudiants voient ces notes</span>
              }
            </span>
            <ion-button (click)="publish()" [disabled]="session.readOnly() || preview().length === 0 || changes() === 0"
              >Publier</ion-button
            >
          </section>

          <div class="ds-seg" role="tablist" aria-label="Vue des résultats">
            <button type="button" role="tab" [attr.aria-selected]="view() === 'preview'" (click)="view.set('preview')">
              Étudiants
            </button>
            <button type="button" role="tab" [attr.aria-selected]="view() === 'ranking'" (click)="view.set('ranking')">
              Classement et prix
            </button>
            <button
              type="button"
              role="tab"
              [attr.aria-selected]="view() === 'published'"
              (click)="view.set('published')"
            >
              Publiés · {{ (published() ?? []).length }}
            </button>
          </div>

          @if (!wide()) {
            @if (view() === 'ranking') {
              <ul class="ds-list">
                @for (r of ranking(); track r.teamId; let i = $index) {
                  @let team = teamById().get(r.teamId);
                  <li>
                    <button type="button" class="ds-row" (click)="rankOpen.set(r.teamId)" [disabled]="!team">
                      <span class="ds-rank" [class.ds-rank--top]="i < finalistsCount()">{{ i + 1 }}</span>
                      <span class="ds-row__main">
                        <span class="ds-row__title">{{ r.teamName }}</span>
                        <span class="ds-row__sub">
                          @if (r.validatedJury === 0 && r.juryGroup === null) {
                            <span class="ds-warn-text">Mini-jury non validé</span>
                          } @else {
                            Mini-jury {{ r.juryGroup | grade: decimals() }}
                          }
                          · semaine {{ r.weekGroup | grade: decimals() }}
                        </span>
                      </span>
                      @if (team?.prizeRank) {
                        <span class="ds-badge ds-badge--ok">{{ prizeLabel(team!.prizeRank) }}</span>
                      } @else if (team?.finalist) {
                        <span class="ds-badge ds-badge--info">Finaliste</span>
                      } @else {
                        <span class="ds-chip ds-chip--add" aria-hidden="true">+ Prix</span>
                      }
                    </button>
                  </li>
                } @empty {
                  <li class="ds-row"><span class="ds-row__sub">Aucune équipe.</span></li>
                }
              </ul>
              @if (!session.readOnly() && ranking().length > 0) {
                <ion-button class="ds-block" expand="block" fill="outline" (click)="markTopFinalists()">
                  Marquer les {{ finalistsCount() }} premières finalistes
                </ion-button>
              }
              <p class="ds-note">
                <ion-icon name="information-circle-outline" aria-hidden="true" />
                Classement indicatif par note de groupe du mini-jury validée, puis de la semaine. Le bonus de prix
                s’ajoute à la note finale des membres (plafonnée à {{ maxGrade() }}).
              </p>
            } @else {
              <ion-searchbar
                class="ds-search"
                placeholder="Nom, e-mail ou équipe"
                aria-label="Chercher un étudiant"
                [debounce]="200"
                [value]="search()"
                (ionInput)="search.set($event.detail.value ?? '')"
              />
              <div class="ds-chips" role="group" aria-label="Filtrer les étudiants">
                <button
                  type="button"
                  class="ds-chip"
                  [attr.aria-pressed]="!statusFilter() && !programFilter()"
                  (click)="statusFilter.set(''); programFilter.set('')"
                >
                  Tous <span class="ds-chip__count">{{ source().length }}</span>
                </button>
                <button
                  type="button"
                  class="ds-chip"
                  [attr.aria-pressed]="statusFilter() === 'incomplete'"
                  (click)="statusFilter.set(statusFilter() === 'incomplete' ? '' : 'incomplete')"
                >
                  Incomplets <span class="ds-chip__count">{{ incompleteCount() }}</span>
                </button>
                @for (p of programs(); track p.id) {
                  <button
                    type="button"
                    class="ds-chip"
                    [attr.aria-pressed]="programFilter() === p.id"
                    (click)="programFilter.set(programFilter() === p.id ? '' : p.id)"
                  >
                    {{ p.id }}
                  </button>
                }
              </div>
              <ul class="ds-list">
                @for (r of rows(); track r.email) {
                  @let g = mainGrade(r);
                  <li>
                    <button type="button" class="ds-row" (click)="detail.set(r)">
                      <span class="ds-row__main">
                        <span class="ds-row__title">{{ r.lastName }} {{ r.firstName }}</span>
                        <span class="ds-row__sub">{{ r.program || '?' }} · {{ r.teamName }}</span>
                        @if (r.issues.length) {
                          <span class="ds-row__sub ds-warn-text">{{ issuesText(r) }}</span>
                        } @else if (view() === 'preview' && everPublished() && isChanged(r)) {
                          <span class="ds-row__sub ds-warn-text">Modifié depuis la publication</span>
                        }
                      </span>
                      <span class="ds-score">
                        <b>{{ g.value | grade: decimals() }}</b>
                        <small>{{ g.label }}</small>
                      </span>
                    </button>
                  </li>
                } @empty {
                  <li class="ds-row">
                    <span class="ds-row__sub">{{
                      view() === 'published'
                        ? 'Aucun résultat publié.'
                        : 'Aucun résultat : affectez des équipes et validez des évaluations.'
                    }}</span>
                  </li>
                }
              </ul>
            }

            <!-- One student: every grade -->
            <ion-modal
              class="ds-sheet"
              [isOpen]="!!detail()"
              [initialBreakpoint]="1"
              [breakpoints]="[0, 1]"
              (didDismiss)="detail.set(null)"
            >
              <ng-template>
                @if (detail(); as r) {
                  <div class="ds-sheet__body">
                    <span class="ds-label">{{ r.program || '?' }} · {{ r.teamName }}</span>
                    <h2>{{ r.firstName }} {{ r.lastName }}</h2>
                    <div class="ds-list ds-block">
                      <dl class="ds-field ds-field--row">
                        <dt>Semaine</dt>
                        <dd>
                          {{ r.weekAvg | grade: decimals() }} <small class="ds-muted">{{ weekDetail(r) }}</small>
                        </dd>
                      </dl>
                      <dl class="ds-field ds-field--row">
                        <dt>Mini-jury</dt>
                        <dd>{{ r.juryGrade | grade: decimals() }}</dd>
                      </dl>
                      <dl class="ds-field ds-field--row">
                        <dt>Avant bonus</dt>
                        <dd>{{ r.finalBeforeBonus | grade: decimals() }}</dd>
                      </dl>
                      <dl class="ds-field ds-field--row">
                        <dt>Bonus de prix</dt>
                        <dd>{{ r.bonus ? '+' + r.bonus : '—' }}</dd>
                      </dl>
                      <dl class="ds-field ds-field--row">
                        <dt>Note finale</dt>
                        <dd>
                          <strong>{{ r.final | grade: decimals() }}</strong> / {{ maxGrade() }}
                        </dd>
                      </dl>
                    </div>
                    @if (r.issues.length) {
                      <ul class="ds-issues">
                        @for (i of r.issues; track i) {
                          <li>{{ issueLabel(i) }}</li>
                        }
                      </ul>
                    }
                  </div>
                }
              </ng-template>
            </ion-modal>

            <!-- One team: finalist and prize -->
            <ion-modal
              class="ds-sheet"
              [isOpen]="!!rankTeam()"
              [initialBreakpoint]="1"
              [breakpoints]="[0, 1]"
              (didDismiss)="rankOpen.set(null)"
            >
              <ng-template>
                @if (rankTeam(); as team) {
                  <div class="ds-sheet__body">
                    <h2>{{ team.name }}</h2>
                    <div class="ds-list ds-block">
                      <ion-toggle
                        class="ds-row"
                        [checked]="team.finalist"
                        [disabled]="session.readOnly()"
                        (ionChange)="setFinalist(team, $event.detail.checked)"
                        >Finaliste (pitch final)</ion-toggle
                      >
                    </div>
                    <span class="ds-label">Prix</span>
                    <div class="ds-choices" role="radiogroup" aria-label="Prix">
                      @for (o of prizeChoices(); track o.value) {
                        <button
                          type="button"
                          role="radio"
                          class="ds-choice"
                          [attr.aria-checked]="(team.prizeRank ?? null) === o.value"
                          [disabled]="session.readOnly()"
                          (click)="setPrize(team, o.value)"
                        >
                          <span class="ds-choice__dot" aria-hidden="true"></span>
                          <span class="ds-row__main">
                            <span class="ds-row__title">{{ o.label }}</span>
                            @if (o.sub) {
                              <span class="ds-row__sub">{{ o.sub }}</span>
                            }
                          </span>
                        </button>
                      }
                    </div>
                  </div>
                }
              </ng-template>
            </ion-modal>
          } @else {
            @if (issueCounts().length > 0 && view() !== 'ranking') {
              <div class="row" role="group" aria-label="Filtrer par problème">
                @for (i of issueCounts(); track i.code) {
                  <button
                    type="button"
                    class="chip-btn"
                    data-color="warning"
                    [attr.aria-pressed]="issueFilter() === i.code"
                    (click)="toggleIssue(i.code)"
                  >
                    {{ issueLabels[i.code] }} <b>{{ i.count }}</b>
                  </button>
                }
              </div>
            }

            @if (view() === 'ranking') {
              <div class="intro-row">
                <p class="hint">
                  Classement indicatif par note de groupe du mini-jury (validée), puis de la semaine. Le bonus de prix
                  s’ajoute à la note finale de chaque membre (plafonnée à {{ maxGrade() }}).
                </p>
                <ion-button fill="outline" size="small" (click)="markTopFinalists()" [disabled]="session.readOnly()">
                  Marquer les {{ finalistsCount() }} premières finalistes
                </ion-button>
              </div>
              <div class="table-wrap">
                <table class="data data--cards">
                  <thead>
                    <tr>
                      <th>Rang et équipe</th>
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
                        <td>
                          <div class="who">
                            <span class="rank" [class.rank--top]="i < finalistsCount()">{{ i + 1 }}</span>
                            <a class="who__name" [routerLink]="['/app/admin/teams', r.teamId]">{{ r.teamName }}</a>
                          </div>
                        </td>
                        <td class="num" data-label="Mini-jury (groupe)">{{ r.juryGroup | grade: decimals() }}</td>
                        <td class="num" data-label="Semaine (groupe)">{{ r.weekGroup | grade: decimals() }}</td>
                        <td class="num" data-label="Jurys validés">{{ r.validatedJury }}</td>
                        <td data-label="Finaliste">
                          @if (team) {
                            <ion-toggle
                              [checked]="team.finalist"
                              [disabled]="session.readOnly()"
                              (ionChange)="setFinalist(team, $event.detail.checked)"
                              aria-label="Finaliste"
                            />
                          }
                        </td>
                        <td class="span" data-label="Prix">
                          @if (team) {
                            <ion-select
                              class="prize"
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
              <div class="filters">
                <ion-searchbar
                  placeholder="Nom, e-mail ou équipe"
                  [debounce]="200"
                  [value]="search()"
                  (ionInput)="search.set($event.detail.value ?? '')"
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
                <span class="filters__count">{{ rows().length | counted: 'étudiant' }}</span>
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
                  <table class="data data--cards">
                    <thead>
                      <tr>
                        <th>Étudiant</th>
                        <th>Équipe</th>
                        <th class="num">Semaine</th>
                        <th class="num">Mini-jury</th>
                        <th class="num col-wide">Avant bonus</th>
                        <th class="num">Bonus</th>
                        <th class="num">Finale</th>
                        <th>Statut</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (r of rows(); track r.email) {
                        <tr>
                          <td class="person-cell">
                            <span class="who__name">{{ r.lastName }} {{ r.firstName }}</span>
                            <div class="small muted break">
                              {{ r.program }}<span class="row-email">{{ r.program ? ' · ' : '' }}{{ r.email }}</span>
                            </div>
                          </td>
                          <td data-label="Équipe">{{ r.teamName }}</td>
                          <td class="num" data-label="Semaine" [title]="weekDetail(r)">
                            {{ r.weekAvg | grade: decimals() }}
                          </td>
                          <td class="num" data-label="Mini-jury">{{ r.juryGrade | grade: decimals() }}</td>
                          <td class="num col-wide" data-label="Avant bonus">
                            {{ r.finalBeforeBonus | grade: decimals() }}
                          </td>
                          <td class="num" data-label="Bonus" [class.td-empty]="!r.bonus">
                            {{ r.bonus ? '+' + r.bonus : '—' }}
                          </td>
                          <td class="num" data-label="Finale">
                            <strong>{{ r.final | grade: decimals() }}</strong>
                          </td>
                          <td class="status-cell span">
                            <ion-badge [color]="r.status === 'complete' ? 'success' : 'warning'">{{
                              r.status === 'complete' ? 'Complet' : 'Incomplet'
                            }}</ion-badge>
                            @if (r.issues.length) {
                              <div class="small muted">{{ issuesText(r) }}</div>
                            }
                            @if (view() === 'preview' && everPublished() && isChanged(r)) {
                              <div class="small">
                                <ion-icon name="sync-outline" aria-hidden="true" /> Modifié depuis la publication
                              </div>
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

  protected readonly wide = wideScreen();
  protected readonly detail = signal<StudentResult | null>(null);
  protected readonly rankOpen = signal<string | null>(null);
  protected readonly rankTeam = computed(() => {
    const id = this.rankOpen();
    return id ? (this.teamById().get(id) ?? null) : null;
  });

  /** Results of the current view, before the search and the filters. */
  protected readonly source = computed(() => (this.view() === 'published' ? (this.published() ?? []) : this.preview()));
  protected readonly incompleteCount = computed(() => this.source().filter((r) => r.status !== 'complete').length);

  /** The most advanced grade: the final one, else the mini-jury, else the week. */
  protected mainGrade(r: StudentResult): { value: number | null; label: string } {
    if (r.final !== null) return { value: r.final, label: 'finale' };
    if (r.juryGrade !== null) return { value: r.juryGrade, label: 'mini-jury' };
    if (r.weekAvg !== null) return { value: r.weekAvg, label: 'semaine' };
    return { value: null, label: 'finale' };
  }

  protected prizeLabel(rank: number | null): string {
    return this.prizes().find((p) => p.rank === rank)?.label ?? `Prix ${rank}`;
  }

  protected readonly prizeChoices = computed(() => [
    { value: null as number | null, label: 'Aucun prix', sub: '' },
    ...this.prizes().map((p) => ({ value: p.rank as number | null, label: p.label, sub: `Bonus : +${p.bonus}` })),
  ]);

  protected async openExports(): Promise<void> {
    const choice = await this.ui.menu({
      header: 'Exporter les résultats',
      items: [
        { value: 'excel', label: 'Résultats et classement (Excel)', icon: 'grid-outline' },
        { value: 'pdf', label: 'Résultats en PDF', icon: 'document-text-outline' },
      ],
    });
    if (choice === 'excel') await this.exportExcel();
    else if (choice === 'pdf') await this.exportPdf();
  }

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

  protected issueLabel(code: string): string {
    return RESULT_ISSUE_LABELS[code as ResultIssue] ?? code;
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
      header: `Publier ${counted(preview.length, 'résultat')} ?`,
      message: incomplete
        ? `${counted(incomplete, 'résultat incomplet', 'résultats incomplets')} (évaluations manquantes ou non validées) : publication en l’état.`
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
      message: `${counted(changes.length, 'équipe change', 'équipes changent')} de statut. Les prix déjà attribués ne changent pas.`,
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
