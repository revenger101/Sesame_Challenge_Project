import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EvaluationsRepository } from '../../../core/data/evaluations.repository';
import { ExportService, stamp } from '../../../core/export/export.service';
import { EVALUATION_STATUS_COLORS, EVALUATION_STATUS_LABELS, STAGE_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { EVALUATION_STAGES, fullName, type Evaluation, type EvaluationStage } from '../../../domain/models';
import { counted } from '../../../domain/plural';
import { normalizeKey } from '../../../domain/roster-import';
import { clock } from '../../../shared/clock';
import { DS } from '../../../shared/ds';
import { formatDate, fromLocalInput, toLocalInput } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';
import { wideScreen } from '../../../shared/viewport';
import { evaluationBadge } from '../../evaluator/evaluation-badge';

interface AssignForm {
  stage: EvaluationStage;
  teamIds: string[];
  evaluatorEmails: string[];
  start: string;
  /** Minutes between two consecutive teams; 0 = same time for all. */
  stepMinutes: number;
  room: string;
}

interface ScheduleForm {
  evaluation: Evaluation;
  at: string;
  room: string;
}

type Quick = 'all' | 'todo' | 'overdue' | 'absent' | 'validated';

const isValidated = (e: Evaluation) => e.locked && (e.status === 'done' || e.status === 'team_absent');

@Component({
  selector: 'app-evaluations-admin',
  imports: [...DS, FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  styles: `
    .cell {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      align-items: center;
    }
  `,
  template: `
    <ion-header>
      <ion-toolbar>
        <app-plus-back />
        <ion-title>Évaluations</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="exportExcel()" aria-label="Exporter les évaluations en Excel"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
          <app-me-button />
        </ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page">
        <p class="ds-lead" [class.is-loading]="evaluations() === undefined">
          {{ validatedCount() }} validée{{ validatedCount() > 1 ? 's' : '' }} sur {{ (evaluations() ?? []).length }}
          @if (lockedCount() > validatedCount()) {
            · {{ lockedCount() | counted: 'verrouillée' }}
          }
        </p>
        <ion-searchbar
          class="ds-search"
          placeholder="Équipe ou évaluateur"
          aria-label="Chercher une équipe ou un évaluateur"
          [debounce]="200"
          [value]="search()"
          (ionInput)="search.set($event.detail.value ?? '')"
        />
        <div class="ds-chips" role="group" aria-label="Filtrer par état">
          @for (c of quickChips(); track c.value) {
            <button
              type="button"
              class="ds-chip"
              [attr.aria-pressed]="quick() === c.value"
              (click)="quick.set(quick() === c.value ? 'all' : c.value)"
            >
              {{ c.label }} <span class="ds-chip__count">{{ c.count }}</span>
            </button>
          }
        </div>

        @if (evaluations() === undefined || teams() === undefined) {
          <ion-skeleton-text animated style="height: 200px; border-radius: 18px" />
        } @else if (!wide()) {
          @for (row of matrix(); track row.team.id) {
            <section class="ds-card ds-card--pad ds-evteam">
              <a class="ds-invite__who" [routerLink]="['/app/admin/teams', row.team.id]">
                <app-avatar [name]="row.team.name" [team]="true" />
                <span class="ds-row__main">
                  <span class="ds-row__title">{{ row.team.name }}</span>
                  <span class="ds-row__sub"
                    >{{ row.team.memberEmails.length | counted: 'membre'
                    }}{{ row.team.supervisorName ? ' · ' + row.team.supervisorName : '' }}</span
                  >
                </span>
              </a>
              @for (stage of stages; track stage) {
                <div class="ds-evteam__stage">
                  <span class="ds-label">{{ stageShort[stage] }}{{ stageTime(row.byStage[stage]) }}</span>
                  <div class="ds-chips ds-chips--wrap">
                    @for (ev of row.byStage[stage]; track ev.id) {
                      @let b = badge(ev);
                      <button
                        type="button"
                        class="ds-evchip"
                        [attr.data-state]="b.cls"
                        (click)="openEvMenu(ev)"
                        [attr.aria-label]="ev.evaluatorName + ' : ' + b.label"
                      >
                        <app-avatar [name]="ev.evaluatorName" />{{ ev.evaluatorName }}
                        <span class="ds-evchip__state">· {{ b.label }}</span>
                        @if (ev.locked) {
                          <ion-icon name="lock-closed-outline" aria-hidden="true" />
                        }
                      </button>
                    }
                    @if (!session.readOnly()) {
                      <button type="button" class="ds-chip ds-chip--add" (click)="openAssign([row.team.id], stage)">
                        <ion-icon name="add-outline" aria-hidden="true" />Ajouter
                      </button>
                    }
                  </div>
                </div>
              }
            </section>
          } @empty {
            <div class="ds-card ds-empty">
              <div class="ds-empty__ill"><ion-icon name="clipboard-outline" aria-hidden="true" /></div>
              <h3>Aucune équipe trouvée</h3>
              <p>Changez la recherche ou le filtre.</p>
            </div>
          }
        } @else {
          <div class="ds-seg" role="tablist" aria-label="Présentation">
            <button type="button" role="tab" [attr.aria-selected]="view() === 'teams'" (click)="view.set('teams')">
              Par équipe
            </button>
            <button type="button" role="tab" [attr.aria-selected]="view() === 'list'" (click)="view.set('list')">
              Liste
            </button>
          </div>
          @if (view() === 'teams') {
            @if (matrix().length === 0) {
              <div class="empty"><ion-icon name="people-outline" />Aucune équipe.</div>
            } @else {
              <div class="table-wrap">
                <table class="data data--cards">
                  <thead>
                    <tr>
                      <th>Équipe</th>
                      @for (stage of stages; track stage) {
                        <th>{{ stageLabels[stage] }}</th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (row of matrix(); track row.team.id) {
                      <tr>
                        <td>
                          <div class="who">
                            <app-avatar [name]="row.team.name" [team]="true" />
                            <div class="who__text">
                              <a class="who__name" [routerLink]="['/app/admin/teams', row.team.id]">{{
                                row.team.name
                              }}</a>
                              <div class="small muted">
                                {{ row.team.memberEmails.length | counted: 'membre'
                                }}{{ row.team.supervisorName ? ' · ' + row.team.supervisorName : '' }}
                              </div>
                            </div>
                          </div>
                        </td>
                        @for (stage of stages; track stage) {
                          <td class="span" [attr.data-label]="stageLabels[stage]">
                            <div class="cell">
                              @for (ev of row.byStage[stage]; track ev.id) {
                                <button
                                  type="button"
                                  class="chip-btn"
                                  [attr.data-color]="statusColors[ev.status]"
                                  (click)="open(ev)"
                                  [title]="
                                    statusLabels[ev.status] + (ev.scheduledAt ? ' · ' + (ev.scheduledAt | frDate) : '')
                                  "
                                >
                                  @if (ev.locked) {
                                    <ion-icon name="lock-closed-outline" />
                                  }
                                  {{ ev.evaluatorName }}<span class="sr-only"> : {{ statusLabels[ev.status] }}</span>
                                </button>
                              }
                              @if (!session.readOnly()) {
                                <ion-button
                                  class="icon-btn"
                                  fill="clear"
                                  (click)="openAssign([row.team.id], stage)"
                                  title="Affecter un évaluateur"
                                  aria-label="Affecter un évaluateur"
                                  ><ion-icon slot="icon-only" name="add-outline"
                                /></ion-button>
                              }
                            </div>
                          </td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          } @else {
            <div class="filters">
              <ion-select
                label="Étape"
                interface="popover"
                [value]="stageFilter()"
                (ionChange)="stageFilter.set($event.detail.value)"
              >
                <ion-select-option value="">Toutes</ion-select-option>
                @for (s of stages; track s) {
                  <ion-select-option [value]="s">{{ stageLabels[s] }}</ion-select-option>
                }
              </ion-select>
              <span class="filters__count">{{ filtered().length | counted: 'évaluation' }}</span>
            </div>
            @if (filtered().length === 0) {
              <div class="empty"><ion-icon name="clipboard-outline" />Aucune évaluation.</div>
            } @else {
              <div class="table-wrap">
                <table class="data data--cards">
                  <thead>
                    <tr>
                      <th>Équipe</th>
                      <th>Étape</th>
                      <th>Évaluateur</th>
                      <th>Horaire</th>
                      <th>Salle</th>
                      <th>Statut</th>
                      <th><span class="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (ev of filtered(); track ev.id) {
                      <tr>
                        <td>
                          <span class="who__name">{{ ev.teamName }}</span>
                        </td>
                        <td class="nowrap" data-label="Étape">{{ ev.stage === 'week' ? 'Semaine' : 'Mini-jury' }}</td>
                        <td data-label="Évaluateur">{{ ev.evaluatorName }}</td>
                        <td class="nowrap" data-label="Horaire">{{ ev.scheduledAt | frDate: 'short' }}</td>
                        <td data-label="Salle" [class.td-empty]="!ev.room">{{ ev.room || '—' }}</td>
                        <td class="nowrap" data-label="Statut">
                          <ion-badge [color]="statusColors[ev.status]">{{ statusLabels[ev.status] }}</ion-badge>
                          @if (ev.locked) {
                            <ion-icon name="lock-closed-outline" role="img" aria-label="Validée et verrouillée" />
                          }
                        </td>
                        <td class="span">
                          <div class="row-actions">
                            <ion-button
                              class="icon-btn"
                              fill="clear"
                              (click)="open(ev)"
                              title="Ouvrir"
                              aria-label="Ouvrir"
                              ><ion-icon slot="icon-only" name="eye-outline"
                            /></ion-button>
                            @if (!session.readOnly()) {
                              <ion-button
                                class="icon-btn"
                                fill="clear"
                                (click)="openSchedule(ev)"
                                title="Replanifier"
                                aria-label="Replanifier"
                                ><ion-icon slot="icon-only" name="time-outline"
                              /></ion-button>
                              <ion-button
                                class="icon-btn"
                                fill="clear"
                                color="danger"
                                (click)="unassign(ev)"
                                [disabled]="ev.locked"
                                title="Retirer"
                                aria-label="Retirer"
                                ><ion-icon slot="icon-only" name="trash-outline"
                              /></ion-button>
                            }
                          </div>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
        }
        <div class="ds-fab-space"></div>
      </div>

      @if (!session.readOnly()) {
        <ion-fab slot="fixed" vertical="bottom" horizontal="end">
          <button type="button" class="ds-fab" (click)="openAssign([], 'week')">
            <ion-icon name="add-outline" aria-hidden="true" />Affecter
          </button>
        </ion-fab>
      }

      <!-- Assignment -->
      <ion-modal
        aria-label="Affecter des évaluateurs"
        [isOpen]="!!assign()"
        (didDismiss)="assign.set(null)"
        class="modal-wide"
      >
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-buttons slot="start"><ion-button (click)="assign.set(null)">Annuler</ion-button></ion-buttons>
              <ion-title>Affecter des évaluateurs</ion-title>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            @if (assign(); as f) {
              <div class="stack" (ionInput)="touch()" (ionChange)="touch()">
                <div class="ds-seg" role="radiogroup" aria-label="Étape">
                  @for (s of stages; track s) {
                    <button
                      type="button"
                      role="radio"
                      [attr.aria-checked]="f.stage === s"
                      [attr.aria-selected]="f.stage === s"
                      (click)="setStage(f, s)"
                    >
                      {{ stageLabels[s] }}
                    </button>
                  }
                </div>
                <div class="ds-split">
                  <span class="ds-label">Équipes · {{ f.teamIds.length }}</span>
                  <button type="button" class="ds-link-btn" (click)="allTeams(f)">
                    {{ f.teamIds.length === sortedTeams().length ? 'Aucune' : 'Toutes' }}
                  </button>
                </div>
                <div class="ds-chips ds-chips--wrap" role="group" aria-label="Équipes">
                  @for (t of sortedTeams(); track t.id) {
                    <button
                      type="button"
                      class="ds-chip"
                      [attr.aria-pressed]="f.teamIds.includes(t.id)"
                      (click)="toggleIn(f, 'teamIds', t.id)"
                    >
                      {{ t.name }}
                    </button>
                  }
                </div>
                <span class="ds-label">Évaluateurs · {{ f.evaluatorEmails.length }}</span>
                @if (evaluators().length === 0) {
                  <p class="ds-note ds-note--warn">
                    <ion-icon name="warning-outline" aria-hidden="true" />Aucun évaluateur : donnez le rôle « Évaluateur
                    » dans Personnes.
                  </p>
                }
                <div class="ds-chips ds-chips--wrap" role="group" aria-label="Évaluateurs">
                  @for (x of evaluators(); track x.email) {
                    <button
                      type="button"
                      class="ds-chip"
                      [attr.aria-pressed]="f.evaluatorEmails.includes(x.email)"
                      [title]="x.load + ' évaluation(s) déjà affectée(s)'"
                      (click)="toggleIn(f, 'evaluatorEmails', x.email)"
                    >
                      {{ x.name }} <span class="ds-chip__count">{{ x.load }}</span>
                    </button>
                  }
                </div>
                <ion-input
                  fill="outline"
                  label="Première équipe"
                  labelPlacement="stacked"
                  type="datetime-local"
                  helperText="Vide : horaire à confirmer plus tard"
                  [(ngModel)]="f.start"
                />
                <div class="ds-two">
                  <ion-input
                    fill="outline"
                    label="Entre deux (min)"
                    labelPlacement="stacked"
                    type="number"
                    min="0"
                    helperText="0 : même horaire"
                    [(ngModel)]="f.stepMinutes"
                  />
                  <ion-input fill="outline" label="Salle" labelPlacement="stacked" [(ngModel)]="f.room" />
                </div>
              </div>
              @if (assignPreview().skipped > 0) {
                <p class="ds-note">
                  <ion-icon name="information-circle-outline" aria-hidden="true" />
                  {{ assignPreview().skipped | counted: 'affectation existe' : 'affectations existent' }} déjà :
                  {{ assignPreview().skipped < 2 ? 'elle est ignorée' : 'elles sont ignorées' }}.
                </p>
              }
              @if (assignPreview().supervising > 0) {
                <p class="ds-note ds-note--warn">
                  <ion-icon name="warning-outline" aria-hidden="true" />
                  {{
                    assignPreview().supervising
                      | counted: 'encadrant évaluerait sa propre équipe' : 'encadrants évalueraient leur propre équipe'
                  }}.
                </p>
              }
            }
          </ion-content>
          <ion-footer class="ds-footbar">
            <div class="ds-savebar">
              <span class="ds-savebar__text">{{ assignSummary() }}</span>
              <ion-button
                (click)="saveAssign(assign()!)"
                [disabled]="!assign() || assignPreview().create === 0 || session.readOnly()"
                >Affecter</ion-button
              >
            </div>
          </ion-footer>
        </ng-template>
      </ion-modal>

      <!-- Reschedule -->
      <ion-modal
        class="ds-sheet"
        [isOpen]="!!schedule()"
        [initialBreakpoint]="1"
        [breakpoints]="[0, 1]"
        (didDismiss)="schedule.set(null)"
      >
        <ng-template>
          @if (schedule(); as s) {
            <div class="ds-sheet__body">
              <h2>Replanifier</h2>
              <p>
                {{ s.evaluation.teamName }} · {{ stageShort[s.evaluation.stage] }} · {{ s.evaluation.evaluatorName }}
              </p>
              <div class="stack">
                <ion-input
                  fill="outline"
                  label="Horaire"
                  labelPlacement="stacked"
                  type="datetime-local"
                  [(ngModel)]="s.at"
                />
                <ion-input fill="outline" label="Salle" labelPlacement="stacked" [(ngModel)]="s.room" />
              </div>
              @if (s.evaluation.locked) {
                <p class="ds-note ds-note--warn">
                  <ion-icon name="warning-outline" aria-hidden="true" />Évaluation validée : la modification est tracée
                  dans le journal.
                </p>
              }
              <ion-button class="ds-block" expand="block" (click)="saveSchedule(s)">Enregistrer</ion-button>
            </div>
          }
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
})
export class EvaluationsAdminPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly repo = inject(EvaluationsRepository);
  private readonly exporter = inject(ExportService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);
  private readonly now = clock();

  protected readonly stages = EVALUATION_STAGES;
  protected readonly stageLabels = STAGE_LABELS;
  protected readonly statusLabels = EVALUATION_STATUS_LABELS;
  protected readonly statusColors = EVALUATION_STATUS_COLORS;

  protected readonly evaluations = live(this.data.evaluations$);
  protected readonly teams = live(this.data.teams$);
  private readonly roster = live(this.data.roster$);

  protected readonly view = signal<'teams' | 'list'>('teams');
  protected readonly search = signal('');
  protected readonly stageFilter = signal<EvaluationStage | ''>('');
  protected readonly quick = signal<Quick>('all');
  protected readonly wide = wideScreen();
  protected readonly badge = evaluationBadge;
  protected readonly stageShort: Record<EvaluationStage, string> = { week: 'Semaine', jury: 'Mini-jury' };

  protected readonly assign = signal<AssignForm | null>(null);
  protected readonly schedule = signal<ScheduleForm | null>(null);
  private readonly formVersion = signal(0);

  protected readonly sortedTeams = computed(() =>
    [...(this.teams() ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
  );

  protected readonly evaluators = computed(() => {
    const load = new Map<string, number>();
    for (const ev of this.evaluations() ?? []) load.set(ev.evaluatorEmail, (load.get(ev.evaluatorEmail) ?? 0) + 1);
    return (this.roster() ?? [])
      .filter((p) => p.active && p.roles.includes('evaluator'))
      .map((p) => ({ email: p.email, name: fullName(p), load: load.get(p.email) ?? 0, entry: p }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  protected readonly lockedCount = computed(() => (this.evaluations() ?? []).filter((e) => e.locked).length);

  /** Scheduled in the past and still not validated. */
  protected readonly overdue = computed(() => {
    const now = this.now().getTime();
    return (this.evaluations() ?? []).filter(
      (e) => !isValidated(e) && e.status !== 'evaluator_absent' && !!e.scheduledAt && e.scheduledAt.getTime() < now,
    );
  });

  private inQuick(ev: Evaluation, quick: Quick): boolean {
    switch (quick) {
      case 'todo':
        return !ev.locked && (ev.status === 'todo' || ev.status === 'in_progress');
      case 'overdue':
        return this.overdue().includes(ev);
      case 'absent':
        return ev.status === 'team_absent' || ev.status === 'evaluator_absent';
      case 'validated':
        return isValidated(ev);
      default:
        return true;
    }
  }

  private matchesState(ev: Evaluation): boolean {
    return this.inQuick(ev, this.quick());
  }

  protected readonly quickChips = computed(() => {
    const list = this.evaluations() ?? [];
    const defs: { value: Quick; label: string }[] = [
      { value: 'todo', label: 'À faire' },
      { value: 'overdue', label: 'En retard' },
      { value: 'absent', label: 'Absences' },
      { value: 'validated', label: 'Validées' },
    ];
    return defs.map((d) => ({ ...d, count: list.filter((ev) => this.inQuick(ev, d.value)).length }));
  });

  protected readonly validatedCount = computed(() => (this.evaluations() ?? []).filter(isValidated).length);

  /** « · sam. 2, 16:45 » after the stage name: the first passage of the team at that stage. */
  protected stageTime(list: readonly Evaluation[]): string {
    const first = list
      .map((e) => e.scheduledAt)
      .filter((d): d is Date => !!d)
      .sort((a, b) => a.getTime() - b.getTime())[0];
    return first ? ` · ${formatDate(first, 'dayShort')}, ${formatDate(first, 'time')}` : '';
  }

  protected async openEvMenu(ev: Evaluation): Promise<void> {
    const ro = this.session.readOnly();
    const choice = await this.ui.menu({
      header: `${ev.evaluatorName} · ${ev.teamName}`,
      items: [
        { value: 'open' as const, label: 'Ouvrir la grille', icon: 'clipboard-outline' },
        ...(ro ? [] : [{ value: 'schedule' as const, label: 'Replanifier', icon: 'time-outline' }]),
        ...(ro || ev.locked
          ? []
          : [{ value: 'remove' as const, label: 'Retirer l’évaluateur', icon: 'trash-outline', destructive: true }]),
      ],
    });
    if (choice === 'open') this.open(ev);
    else if (choice === 'schedule') this.openSchedule(ev);
    else if (choice === 'remove') await this.unassign(ev);
  }

  protected setStage(f: AssignForm, stage: EvaluationStage): void {
    f.stage = stage;
    if (stage === 'jury' && !f.stepMinutes) f.stepMinutes = 20;
    this.touch();
  }

  protected toggleIn(f: AssignForm, key: 'teamIds' | 'evaluatorEmails', id: string): void {
    f[key] = f[key].includes(id) ? f[key].filter((x) => x !== id) : [...f[key], id];
    this.touch();
  }

  protected allTeams(f: AssignForm): void {
    f.teamIds = f.teamIds.length === this.sortedTeams().length ? [] : this.sortedTeams().map((t) => t.id);
    this.touch();
  }

  /** « 4 passages de 09:00 à 10:15 · 8 évaluations ». */
  protected readonly assignSummary = computed(() => {
    this.formVersion();
    const f = this.assign();
    const create = this.assignPreview().create;
    if (!f) return '';
    if (f.teamIds.length === 0 || f.evaluatorEmails.length === 0) return 'Choisissez des équipes et des évaluateurs.';
    const start = fromLocalInput(f.start);
    const n = f.teamIds.length;
    const step = Math.max(0, Number(f.stepMinutes) || 0);
    const when = start
      ? step > 0 && n > 1
        ? ` de ${formatDate(start, 'time')} à ${formatDate(new Date(start.getTime() + (n - 1) * step * 60_000), 'time')}`
        : ` à ${formatDate(start, 'time')}`
      : '';
    return `${counted(n, 'passage')}${when} · ${counted(create, 'évaluation')}`;
  });

  private matches(ev: Evaluation): boolean {
    const q = normalizeKey(this.search());
    if (q && !normalizeKey(`${ev.teamName}${ev.evaluatorName}${ev.evaluatorEmail}`).includes(q)) return false;
    return this.matchesState(ev);
  }

  protected readonly filtered = computed(() => {
    const stage = this.stageFilter();
    return (this.evaluations() ?? [])
      .filter((ev) => (!stage || ev.stage === stage) && this.matches(ev))
      .sort(
        (a, b) =>
          (a.scheduledAt?.getTime() ?? Infinity) - (b.scheduledAt?.getTime() ?? Infinity) ||
          a.teamName.localeCompare(b.teamName) ||
          a.stage.localeCompare(b.stage),
      );
  });

  protected readonly matrix = computed(() => {
    const byTeam = new Map<string, Evaluation[]>();
    for (const ev of this.evaluations() ?? []) byTeam.set(ev.teamId, [...(byTeam.get(ev.teamId) ?? []), ev]);
    const q = normalizeKey(this.search());
    const byState = this.quick() !== 'all';
    return this.sortedTeams()
      .map((team) => {
        const all = byTeam.get(team.id) ?? [];
        const teamMatches = !q || normalizeKey(team.name).includes(q);
        // A team found by name shows all its evaluations (filtered by state only).
        const shown = all.filter((ev) => (teamMatches ? this.matchesState(ev) : this.matches(ev)));
        const byStage: Record<EvaluationStage, Evaluation[]> = {
          week: shown.filter((e) => e.stage === 'week'),
          jury: shown.filter((e) => e.stage === 'jury'),
        };
        const visible = byState ? shown.length > 0 : teamMatches || shown.length > 0;
        return { team, byStage, visible };
      })
      .filter((row) => row.visible);
  });

  protected open(ev: Evaluation): void {
    void this.router.navigate(['/app/evaluations', ev.id]);
  }

  protected touch(): void {
    this.formVersion.update((v) => v + 1);
  }

  // ── Assignment ─────────────────────────────────────────────────────────

  protected openAssign(teamIds: string[], stage: EvaluationStage): void {
    const sameStage = (this.evaluations() ?? []).filter((e) => e.stage === stage && e.room);
    this.assign.set({
      stage,
      teamIds,
      evaluatorEmails: [],
      start: '',
      stepMinutes: stage === 'jury' ? 20 : 0,
      room: sameStage.at(-1)?.room ?? '',
    });
  }

  protected readonly assignPreview = computed(() => {
    this.formVersion();
    const f = this.assign();
    if (!f) return { create: 0, skipped: 0, supervising: 0 };
    const existing = this.evaluations() ?? [];
    const teams = new Map((this.teams() ?? []).map((t) => [t.id, t]));
    let create = 0;
    let skipped = 0;
    let supervising = 0;
    for (const teamId of f.teamIds) {
      for (const email of f.evaluatorEmails) {
        if (existing.some((e) => e.teamId === teamId && e.stage === f.stage && e.evaluatorEmail === email))
          skipped += 1;
        else {
          create += 1;
          if (teams.get(teamId)?.supervisorEmail === email) supervising += 1;
        }
      }
    }
    return { create, skipped, supervising };
  });

  protected async saveAssign(f: AssignForm): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    const teams = this.sortedTeams().filter((t) => f.teamIds.includes(t.id));
    const evaluators = this.evaluators()
      .filter((x) => f.evaluatorEmails.includes(x.email))
      .map((x) => x.entry);
    const start = fromLocalInput(f.start);
    const step = Math.max(0, Number(f.stepMinutes) || 0);
    const existing = this.evaluations() ?? [];
    const done = await this.ui.busy(
      async () => {
        let created = 0;
        for (const [i, team] of teams.entries()) {
          const scheduledAt = start ? new Date(start.getTime() + i * step * 60_000) : null;
          created += await this.repo.assign(
            eid,
            team,
            f.stage,
            evaluators,
            { scheduledAt, room: f.room.trim() },
            existing,
          );
        }
        return created;
      },
      { message: 'Affectation…' },
    );
    if (done !== undefined) {
      void this.ui.success(`${counted(done, 'évaluation créée', 'évaluations créées')}.`);
      this.assign.set(null);
    }
  }

  // ── Changes ────────────────────────────────────────────────────────────

  protected openSchedule(ev: Evaluation): void {
    this.schedule.set({ evaluation: ev, at: toLocalInput(ev.scheduledAt), room: ev.room });
  }

  protected async saveSchedule(s: ScheduleForm): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    const at = fromLocalInput(s.at);
    const done = await this.ui.busy(() => this.repo.reschedule(eid, s.evaluation, at, s.room.trim()).then(() => true), {
      success: 'Évaluation replanifiée, l’évaluateur est notifié.',
    });
    if (done) this.schedule.set(null);
  }

  protected async unassign(ev: Evaluation): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    const hasScores = Object.keys(ev.groupScores).length > 0 || Object.keys(ev.individualScores).length > 0;
    const ok = await this.ui.confirm({
      header: `Retirer ${ev.evaluatorName} ?`,
      message: `${ev.teamName} — ${STAGE_LABELS[ev.stage]}.${hasScores ? ' Les notes déjà saisies seront perdues.' : ''}`,
      confirmText: 'Retirer',
      destructive: true,
    });
    if (!ok) return;
    await this.ui.busy(() => this.repo.unassign(eid, ev, this.evaluations() ?? []), { success: 'Évaluation retirée.' });
  }

  protected async exportExcel(): Promise<void> {
    const rows = this.filtered().map((ev) => ({
      Équipe: ev.teamName,
      Étape: STAGE_LABELS[ev.stage],
      Évaluateur: ev.evaluatorName,
      'E-mail évaluateur': ev.evaluatorEmail,
      Horaire: ev.scheduledAt,
      Salle: ev.room,
      Statut: EVALUATION_STATUS_LABELS[ev.status],
      Verrouillée: ev.locked,
      'Validée le': ev.validatedAt,
      Révisions: ev.revision,
    }));
    await this.ui.busy(() => this.exporter.excel(`evaluations-${stamp()}`, [{ name: 'Évaluations', rows }]));
  }
}
