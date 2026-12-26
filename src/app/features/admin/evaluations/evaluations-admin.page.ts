import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EvaluationsRepository } from '../../../core/data/evaluations.repository';
import { ExportService, stamp } from '../../../core/export/export.service';
import { EVALUATION_STATUS_COLORS, EVALUATION_STATUS_LABELS, STAGE_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import {
  EVALUATION_STAGES,
  EVALUATION_STATUSES,
  fullName,
  type Evaluation,
  type EvaluationStage,
  type EvaluationStatus,
} from '../../../domain/models';
import { counted } from '../../../domain/plural';
import { normalizeKey } from '../../../domain/roster-import';
import { clock } from '../../../shared/clock';
import { MeButtonComponent } from '../../../shared/ds';
import { fromLocalInput, toLocalInput } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';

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

const isValidated = (e: Evaluation) => e.locked && (e.status === 'done' || e.status === 'team_absent');

@Component({
  selector: 'app-evaluations-admin',
  imports: [MeButtonComponent, FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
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
        <ion-title>Évaluations</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="exportExcel()" title="Exporter en Excel" aria-label="Exporter en Excel"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
          <ion-button
            class="act"
            color="primary"
            fill="solid"
            (click)="openAssign([], 'week')"
            [disabled]="session.readOnly()"
            title="Affecter des évaluateurs"
            aria-label="Affecter des évaluateurs"
            ><ion-icon slot="start" name="add-outline" /><span class="btn-label">Affecter</span></ion-button
          >
        </ion-buttons>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [value]="view()" (ionChange)="view.set($any($event.detail.value))">
          <ion-segment-button value="teams">Par équipe</ion-segment-button>
          <ion-segment-button value="list">Liste</ion-segment-button>
        </ion-segment>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page stack">
        <div class="filters">
          <ion-searchbar
            placeholder="Équipe ou évaluateur"
            [debounce]="200"
            [value]="search()"
            (ionInput)="search.set($event.detail.value ?? '')"
          />
        </div>
        <div class="row" role="group" aria-label="Filtrer par statut">
          @for (s of statuses; track s) {
            <button
              type="button"
              class="chip-btn"
              [attr.data-color]="statusColors[s]"
              [attr.aria-pressed]="statusFilter() === s"
              (click)="toggleStatus(s)"
            >
              {{ statusLabels[s] }} <b>{{ statusCounts()[s] }}</b>
            </button>
          }
          <button
            type="button"
            class="chip-btn"
            data-color="danger"
            [attr.aria-pressed]="overdueOnly()"
            (click)="toggleOverdue()"
          >
            En retard <b>{{ overdue().length }}</b>
          </button>
          <span class="small muted"
            ><ion-icon name="lock-closed-outline" aria-hidden="true" />
            {{ lockedCount() | counted: 'verrouillée' }}</span
          >
        </div>

        @if (evaluations() === undefined || teams() === undefined) {
          <ion-progress-bar type="indeterminate" />
        } @else if (view() === 'teams') {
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
      </div>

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
              <ion-title>Affecter des évaluateurs</ion-title>
              <ion-buttons slot="end"><ion-button (click)="assign.set(null)">Fermer</ion-button></ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            @if (assign(); as f) {
              <div class="form-grid" (ionInput)="touch()" (ionChange)="touch()">
                <ion-item class="span">
                  <ion-select label="Étape" labelPlacement="stacked" interface="popover" [(ngModel)]="f.stage">
                    @for (s of stages; track s) {
                      <ion-select-option [value]="s">{{ stageLabels[s] }}</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
                <ion-item class="span">
                  <ion-select label="Équipes" labelPlacement="stacked" [multiple]="true" [(ngModel)]="f.teamIds">
                    @for (t of sortedTeams(); track t.id) {
                      <ion-select-option [value]="t.id">{{ t.name }}</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
                <ion-item class="span">
                  <ion-select
                    label="Évaluateurs"
                    labelPlacement="stacked"
                    [multiple]="true"
                    [(ngModel)]="f.evaluatorEmails"
                  >
                    @for (x of evaluators(); track x.email) {
                      <ion-select-option [value]="x.email">{{ x.name }} ({{ x.load }})</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
                <ion-item
                  ><ion-input
                    label="Horaire (première équipe)"
                    labelPlacement="stacked"
                    type="datetime-local"
                    [(ngModel)]="f.start"
                /></ion-item>
                <ion-item>
                  <ion-input
                    label="Minutes entre deux équipes"
                    labelPlacement="stacked"
                    type="number"
                    min="0"
                    [(ngModel)]="f.stepMinutes"
                    helperText="0 = même horaire pour toutes"
                  />
                </ion-item>
                <ion-item class="span"
                  ><ion-input label="Salle" labelPlacement="stacked" [(ngModel)]="f.room"
                /></ion-item>
              </div>
              @if (evaluators().length === 0) {
                <div class="callout callout--warning">
                  Aucun évaluateur : donnez le rôle « Évaluateur » dans Personnes.
                </div>
              }
              <div class="callout callout--info">
                {{ assignPreview().create | counted: 'évaluation' }} à créer.
                @if (assignPreview().skipped > 0) {
                  {{ assignPreview().skipped | counted: 'affectation existe' : 'affectations existent' }} déjà et
                  {{ assignPreview().skipped < 2 ? 'est ignorée' : 'sont ignorées' }}.
                }
                @if (assignPreview().supervising > 0) {
                  <strong
                    >Attention :
                    {{
                      assignPreview().supervising
                        | counted
                          : 'encadrant évaluerait sa propre équipe'
                          : 'encadrants évalueraient leur propre équipe'
                    }}.</strong
                  >
                }
                Les évaluateurs sont notifiés.
              </div>
              <div class="form-actions">
                <ion-button (click)="saveAssign(f)" [disabled]="assignPreview().create === 0 || session.readOnly()"
                  >Affecter</ion-button
                >
              </div>
            }
          </ion-content>
        </ng-template>
      </ion-modal>

      <!-- Reschedule -->
      <ion-modal aria-label="Replanifier" [isOpen]="!!schedule()" (didDismiss)="schedule.set(null)">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-title>Replanifier</ion-title>
              <ion-buttons slot="end"><ion-button (click)="schedule.set(null)">Fermer</ion-button></ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            @if (schedule(); as s) {
              <p>
                <strong>{{ s.evaluation.teamName }}</strong> · {{ s.evaluation.stage | label: 'stage' }} ·
                {{ s.evaluation.evaluatorName }}
              </p>
              <div class="form-grid">
                <ion-item
                  ><ion-input label="Horaire" labelPlacement="stacked" type="datetime-local" [(ngModel)]="s.at"
                /></ion-item>
                <ion-item><ion-input label="Salle" labelPlacement="stacked" [(ngModel)]="s.room" /></ion-item>
              </div>
              @if (s.evaluation.locked) {
                <div class="callout callout--warning">
                  Évaluation validée : la modification est tracée dans le journal.
                </div>
              }
              <div class="form-actions">
                <ion-button (click)="saveSchedule(s)">Enregistrer</ion-button>
              </div>
            }
          </ion-content>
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
  protected readonly statuses = EVALUATION_STATUSES;
  protected readonly statusLabels = EVALUATION_STATUS_LABELS;
  protected readonly statusColors = EVALUATION_STATUS_COLORS;

  protected readonly evaluations = live(this.data.evaluations$);
  protected readonly teams = live(this.data.teams$);
  private readonly roster = live(this.data.roster$);

  protected readonly view = signal<'teams' | 'list'>('teams');
  protected readonly search = signal('');
  protected readonly stageFilter = signal<EvaluationStage | ''>('');
  protected readonly statusFilter = signal<EvaluationStatus | null>(null);
  protected readonly overdueOnly = signal(false);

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

  protected readonly statusCounts = computed(() => {
    const out = Object.fromEntries(EVALUATION_STATUSES.map((s) => [s, 0])) as Record<EvaluationStatus, number>;
    for (const ev of this.evaluations() ?? []) out[ev.status] += 1;
    return out;
  });

  protected readonly lockedCount = computed(() => (this.evaluations() ?? []).filter((e) => e.locked).length);

  /** Scheduled in the past and still not validated. */
  protected readonly overdue = computed(() => {
    const now = this.now().getTime();
    return (this.evaluations() ?? []).filter(
      (e) => !isValidated(e) && e.status !== 'evaluator_absent' && !!e.scheduledAt && e.scheduledAt.getTime() < now,
    );
  });

  private matchesState(ev: Evaluation): boolean {
    if (this.statusFilter() && ev.status !== this.statusFilter()) return false;
    if (this.overdueOnly() && !this.overdue().includes(ev)) return false;
    return true;
  }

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
    const byState = !!this.statusFilter() || this.overdueOnly();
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

  protected toggleStatus(s: EvaluationStatus): void {
    this.statusFilter.update((current) => (current === s ? null : s));
  }

  protected toggleOverdue(): void {
    this.overdueOnly.update((v) => !v);
  }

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
