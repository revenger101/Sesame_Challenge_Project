import { Component, computed, effect, inject, input, signal, untracked, type OnDestroy } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, of, switchMap } from 'rxjs';

import { live } from '../../core/data/edition-data.service';
import { EvaluationsRepository, type ScoresInput } from '../../core/data/evaluations.repository';
import { TeamsRepository } from '../../core/data/teams.repository';
import type { DocWithMeta } from '../../core/firebase/firestore-utils';
import { EVALUATION_STATUS_COLORS, evaluationIssueLabel } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import { stageGrade, validateEvaluation, weightedScore } from '../../domain/grading';
import {
  EVALUATION_STATUSES,
  fullName,
  type Criterion,
  type Evaluation,
  type EvaluationStatus,
  type IndividualScore,
  type ScoreMap,
} from '../../domain/models';
import { toNumber } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

interface FormState {
  status: EvaluationStatus;
  group: ScoreMap;
  individual: Record<string, IndividualScore>;
}

const AUTOSAVE_MS = 1200;

function cloneForm(ev: Evaluation): FormState {
  return {
    status: ev.status,
    group: { ...ev.groupScores },
    individual: Object.fromEntries(
      Object.keys(ev.members).map((email) => {
        const s = ev.individualScores[email];
        return [email, { absent: s?.absent ?? false, criteria: { ...(s?.criteria ?? {}) } }];
      }),
    ),
  };
}

@Component({
  selector: 'app-grading',
  imports: [FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button [defaultHref]="session.isStaff() ? '/app/admin/evaluations' : '/app/evaluations'"
        /></ion-buttons>
        <ion-title>{{ ev()?.teamName || 'Évaluation' }}</ion-title>
        @if (ev(); as e) {
          <ion-buttons slot="end">
            <ion-button [routerLink]="['/app/supervision', e.teamId]" title="Voir l’équipe" aria-label="Voir l’équipe"
              ><ion-icon slot="icon-only" name="eye-outline"
            /></ion-button>
          </ion-buttons>
        }
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow stack">
        @if (doc() === undefined) {
          <ion-skeleton-text animated style="height: 160px" />
        } @else if (ev(); as e) {
          <!-- Summary -->
          <div class="panel">
            <div class="panel__head">
              <h3>{{ e.stage | label: 'stage' }}</h3>
              <div class="row">
                <ion-badge [color]="statusColors[form()?.status ?? e.status]">{{
                  form()?.status ?? e.status | label: 'evaluationStatus'
                }}</ion-badge>
                @if (e.locked) {
                  <ion-badge color="primary">Validée et verrouillée</ion-badge>
                }
              </div>
            </div>
            <p class="muted small">
              {{ e.scheduledAt ? (e.scheduledAt | frDate) : 'Horaire à confirmer' }}{{ e.room ? ' · ' + e.room : '' }} ·
              Évaluateur :
              {{ e.evaluatorName || e.evaluatorEmail }}
            </p>
            <p class="small sync">
              <ion-icon
                aria-hidden="true"
                [name]="doc()?.pendingWrites ? 'cloud-upload-outline' : 'cloud-done-outline'"
              />
              {{ doc()?.pendingWrites ? 'Enregistré sur l’appareil, synchronisation en attente' : 'Synchronisé' }}
            </p>
            @if (e.locked && !correcting()) {
              <p class="muted small">
                Validée le {{ e.validatedAt | frDate }}.
                {{
                  session.isStaff()
                    ? 'Rouvrez-la ou corrigez-la (motif obligatoire, tracé dans le journal).'
                    : 'Seule la coordination peut la modifier.'
                }}
              </p>
            }
          </div>

          @if (form(); as f) {
            @if (canEdit()) {
              <ion-item lines="none" class="field-toggle ion-no-margin">
                <ion-toggle [checked]="f.status === 'team_absent'" (ionChange)="setTeamAbsent($event.detail.checked)"
                  >Équipe absente</ion-toggle
                >
              </ion-item>
            }

            @if (f.status !== 'team_absent' && f.status !== 'evaluator_absent') {
              <!-- Group criteria -->
              <div class="section-title">Critères de groupe ({{ weights().group * 100 }} %)</div>
              <div class="panel">
                @for (c of groupCriteria(); track c.id) {
                  <div class="criterion">
                    <div class="criterion__text">
                      {{ c.label }}
                      <small>Coef. {{ c.weight }}{{ c.description ? ' · ' + c.description : '' }}</small>
                    </div>
                    @if (c.optional && canEdit()) {
                      <ion-checkbox
                        [checked]="f.group[c.id] === null"
                        (ionChange)="setGroupNA(c, $event.detail.checked)"
                        labelPlacement="end"
                        >N/A</ion-checkbox
                      >
                    }
                    @if (f.group[c.id] !== null || !c.optional) {
                      <ion-input
                        class="score-input"
                        fill="outline"
                        type="number"
                        inputmode="decimal"
                        [min]="0"
                        [max]="maxGrade()"
                        step="0.25"
                        [attr.aria-label]="c.label"
                        [value]="f.group[c.id] ?? ''"
                        [readonly]="!canEdit()"
                        (ionInput)="setGroup(c.id, $event.detail.value)"
                        ><span slot="end" class="unit">/ {{ maxGrade() }}</span></ion-input
                      >
                    }
                  </div>
                }
                <p class="subtotal">
                  Note de groupe : <strong>{{ groupScore() | grade }}</strong> / {{ maxGrade() }}
                </p>
              </div>

              <!-- Individual criteria -->
              <div class="section-title">Critères individuels ({{ weights().individual * 100 }} %)</div>
              @for (m of members(); track m.email) {
                <div class="panel">
                  <div class="panel__head">
                    <div class="who">
                      <app-avatar [name]="m.name" />
                      <div class="who__text">
                        <div class="who__name">{{ m.name }}</div>
                        <div class="muted small">{{ m.program || '—' }}</div>
                      </div>
                    </div>
                    @if (canEdit()) {
                      <ion-checkbox
                        [checked]="f.individual[m.email]?.absent"
                        (ionChange)="setAbsent(m.email, $event.detail.checked)"
                        labelPlacement="end"
                        >Absent</ion-checkbox
                      >
                    } @else if (f.individual[m.email]?.absent) {
                      <ion-badge color="danger">Absent</ion-badge>
                    }
                  </div>
                  @if (!f.individual[m.email]?.absent) {
                    @for (c of individualCriteria(); track c.id) {
                      <div class="criterion">
                        <div class="criterion__text">
                          {{ c.label }}
                          <small>Coef. {{ c.weight }}{{ c.description ? ' · ' + c.description : '' }}</small>
                        </div>
                        <ion-input
                          class="score-input"
                          fill="outline"
                          type="number"
                          inputmode="decimal"
                          [min]="0"
                          [max]="maxGrade()"
                          step="0.25"
                          [attr.aria-label]="c.label + ' — ' + m.name"
                          [value]="f.individual[m.email]?.criteria?.[c.id] ?? ''"
                          [readonly]="!canEdit()"
                          (ionInput)="setIndividual(m.email, c.id, $event.detail.value)"
                          ><span slot="end" class="unit">/ {{ maxGrade() }}</span></ion-input
                        >
                      </div>
                    }
                    <p class="subtotal">
                      Individuel : <strong>{{ preview()[m.email]?.individual | grade }}</strong> · Note de l’étape :
                      <strong>{{ preview()[m.email]?.stage | grade }}</strong> / {{ maxGrade() }}
                    </p>
                  }
                </div>
              }
            }

            @if (issues().length > 0 && canEdit()) {
              <div class="callout callout--warning">
                À compléter avant validation :
                <ul>
                  @for (i of issues().slice(0, 8); track $index) {
                    <li>{{ i }}</li>
                  }
                  @if (issues().length > 8) {
                    <li>… et {{ issues().length - 8 | counted: 'autre' }}</li>
                  }
                </ul>
              </div>
            }
          }

          <!-- Private notes -->
          @if (canSeeNotes()) {
            <div class="section-title">Notes internes (non visibles par l’équipe)</div>
            <div class="panel">
              <ion-textarea
                fill="outline"
                [autoGrow]="true"
                placeholder="Observations pour le jury et la coordination…"
                [value]="notesDraft()"
                [readonly]="!canEditNotes()"
                (ionInput)="notesDraft.set($event.detail.value ?? '')"
              />
              @if (canEditNotes() && notesDirty()) {
                <div class="form-actions">
                  <ion-button size="small" (click)="saveNotes()">Enregistrer les notes</ion-button>
                </div>
              }
            </div>
          }

          <!-- Advice to the team -->
          @if (isMine() && !session.readOnly()) {
            <div class="section-title">Conseil à l’équipe (visible par les membres)</div>
            <div class="panel">
              <ion-textarea
                fill="outline"
                [autoGrow]="true"
                placeholder="Un conseil pour la suite du projet…"
                [(ngModel)]="adviceText"
              />
              <div class="form-actions">
                <ion-button size="small" [disabled]="!adviceText().trim()" (click)="sendAdvice()"
                  ><ion-icon slot="start" name="send-outline" />Publier</ion-button
                >
              </div>
              @for (a of myAdvice(); track a.id) {
                <div class="callout callout--info">
                  <p class="prewrap ion-no-margin">{{ a.text }}</p>
                  <div class="row row--between">
                    <span class="muted small">{{ a.at | frDate }}</span>
                    <ion-button size="small" fill="clear" color="danger" (click)="deleteAdvice(a.id)"
                      >Supprimer</ion-button
                    >
                  </div>
                </div>
              }
            </div>
          }
        } @else {
          <div class="empty">
            <ion-icon name="lock-closed-outline" />
            Évaluation introuvable ou non accessible.
          </div>
        }
      </div>
    </ion-content>

    @if (ev(); as e) {
      @if (form(); as f) {
        @if (canEdit() || (session.isStaff() && !session.readOnly())) {
          <ion-footer>
            <ion-toolbar>
              <div class="action-bar">
                <div class="action-bar__info">
                  @if (f.status === 'team_absent' || f.status === 'evaluator_absent') {
                    {{ f.status | label: 'evaluationStatus' }}
                  } @else {
                    <strong>{{ progress().filled }} / {{ progress().total }}</strong> notes saisies
                  }
                </div>
                <div class="action-bar__buttons">
                  @if (session.isStaff() && !session.readOnly()) {
                    <ion-select
                      class="pill"
                      interface="popover"
                      label="Statut"
                      [value]="f.status"
                      (ionChange)="staffStatus($event.detail.value)"
                      [disabled]="e.locked && !correcting()"
                    >
                      @for (s of statuses; track s) {
                        <ion-select-option [value]="s">{{ s | label: 'evaluationStatus' }}</ion-select-option>
                      }
                    </ion-select>
                    @if (e.locked && !correcting()) {
                      <ion-button fill="outline" (click)="correcting.set(true)"
                        ><ion-icon slot="start" name="create-outline" />Corriger</ion-button
                      >
                      <ion-button fill="outline" color="warning" (click)="reopen()"
                        ><ion-icon slot="start" name="lock-open-outline" />Rouvrir</ion-button
                      >
                    }
                    @if (correcting()) {
                      <ion-button fill="clear" (click)="cancelCorrection()">Annuler</ion-button>
                      <ion-button color="warning" (click)="saveCorrection()">Enregistrer la correction</ion-button>
                    }
                  }
                  @if (!e.locked && canEdit()) {
                    <ion-button
                      (click)="validate()"
                      [disabled]="issues().length > 0 || f.status === 'evaluator_absent'"
                    >
                      <ion-icon slot="start" name="lock-closed-outline" />Valider et verrouiller
                    </ion-button>
                  }
                </div>
              </div>
            </ion-toolbar>
          </ion-footer>
        }
      }
    }
  `,
})
export class GradingPage implements OnDestroy {
  readonly evaluationId = input.required<string>();

  protected readonly session = inject(SessionService);
  private readonly repo = inject(EvaluationsRepository);
  private readonly teams = inject(TeamsRepository);
  private readonly ui = inject(UiService);

  protected readonly statusColors = EVALUATION_STATUS_COLORS;
  protected readonly statuses = EVALUATION_STATUSES;

  private readonly key = computed(() => {
    const eid = this.session.editionId();
    return eid ? { eid, id: this.evaluationId() } : null;
  });

  protected readonly doc = live<DocWithMeta<Evaluation>>(
    toObservable(this.key).pipe(
      switchMap((k) =>
        k
          ? this.repo
              .watchOne(k.eid, k.id)
              .pipe(
                catchError(() => of({ data: null, pendingWrites: false, fromCache: false } as DocWithMeta<Evaluation>)),
              )
          : of({ data: null, pendingWrites: false, fromCache: false } as DocWithMeta<Evaluation>),
      ),
    ),
  );
  protected readonly ev = computed(() => this.doc()?.data ?? null);

  private readonly notes = live(
    toObservable(computed(() => (this.canSeeNotes() ? this.key() : null))).pipe(
      switchMap((k) => (k ? this.repo.watchNotes(k.eid, k.id).pipe(catchError(() => of(null))) : of(null))),
    ),
  );
  private readonly advice = live(
    toObservable(
      computed(() => {
        const k = this.key();
        const ev = this.ev();
        return k && ev && this.isMine() ? `${k.eid}|${ev.teamId}` : null;
      }),
    ).pipe(
      switchMap((key) => {
        if (!key) return of([]);
        const [eid, teamId] = key.split('|');
        return this.teams.watchAdvice(eid, teamId).pipe(catchError(() => of([])));
      }),
    ),
  );

  protected readonly form = signal<FormState | null>(null);
  protected readonly correcting = signal(false);
  protected readonly notesDraft = signal('');
  protected readonly adviceText = signal('');
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Revision + lock state the form was loaded from: reloaded only when they change. */
  private loadedFrom = '';

  private readonly grading = computed(() => this.session.edition()?.grading ?? null);
  protected readonly groupCriteria = computed<Criterion[]>(() => this.grading()?.groupCriteria ?? []);
  protected readonly individualCriteria = computed<Criterion[]>(() => this.grading()?.individualCriteria ?? []);
  protected readonly maxGrade = computed(() => this.grading()?.maxGrade ?? 20);
  protected readonly weights = computed(
    () => this.grading()?.weights ?? { week: 0.3, jury: 0.7, individual: 0.4, group: 0.6 },
  );

  protected readonly isMine = computed(() => this.ev()?.evaluatorEmail === this.session.email());
  protected readonly canEdit = computed(() => {
    const ev = this.ev();
    if (!ev || this.session.readOnly()) return false;
    if (this.session.isStaff()) return !ev.locked || this.correcting();
    return this.isMine() && !ev.locked && this.session.hasRole('evaluator');
  });
  protected readonly canSeeNotes = computed(() => this.session.isStaff() || this.isMine());
  protected readonly canEditNotes = computed(
    () => !this.session.readOnly() && (this.session.isStaff() || (this.isMine() && !this.ev()?.locked)),
  );
  protected readonly notesDirty = computed(() => this.notesDraft() !== (this.notes()?.text ?? ''));

  protected readonly members = computed(() =>
    Object.entries(this.ev()?.members ?? {})
      .map(([email, m]) => ({ email, name: fullName(m), program: m.program }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );

  protected readonly groupScore = computed(() => {
    const f = this.form();
    return f ? weightedScore(f.group, this.groupCriteria()) : null;
  });

  /** Scores entered so far; "not applicable" counts as entered, absent students are left out. */
  protected readonly progress = computed(() => {
    const f = this.form();
    let filled = 0;
    let total = 0;
    if (!f) return { filled, total };
    const add = (scores: ScoreMap, criteria: readonly Criterion[]) => {
      for (const c of criteria) {
        const score = scores[c.id];
        total += 1;
        if (score !== undefined && (score !== null || c.optional)) filled += 1;
      }
    };
    add(f.group, this.groupCriteria());
    for (const s of Object.values(f.individual)) if (!s.absent) add(s.criteria, this.individualCriteria());
    return { filled, total };
  });

  protected readonly preview = computed(() => {
    const f = this.form();
    const out: Record<string, { individual: number | null; stage: number | null }> = {};
    if (!f) return out;
    const group = this.groupScore();
    for (const [email, s] of Object.entries(f.individual)) {
      const individual = s.absent ? null : weightedScore(s.criteria, this.individualCriteria());
      out[email] = {
        individual,
        stage: individual !== null && group !== null ? stageGrade(individual, group, this.weights()) : null,
      };
    }
    return out;
  });

  protected readonly issues = computed(() => {
    const f = this.form();
    const ev = this.ev();
    const grading = this.grading();
    if (!f || !ev || !grading) return [];
    const criteria = [...grading.groupCriteria, ...grading.individualCriteria];
    const names = new Map(this.members().map((m) => [m.email, m.name]));
    return validateEvaluation(
      { status: f.status, groupScores: f.group, individualScores: f.individual, members: ev.members },
      grading,
    ).map((i) =>
      evaluationIssueLabel(
        i,
        (id) => criteria.find((c) => c.id === id)?.label ?? id,
        (email) => names.get(email) ?? email,
      ),
    );
  });

  constructor() {
    // (Re)loads the form from the document on first load, and whenever the
    // lock or revision changes (validation, reopening, staff correction).
    effect(() => {
      const ev = this.ev();
      if (!ev) return;
      const marker = `${ev.id}|${ev.locked}|${ev.revision}`;
      untracked(() => {
        if (marker === this.loadedFrom && this.form()) return;
        this.loadedFrom = marker;
        this.dirty = false;
        this.correcting.set(false);
        this.form.set(cloneForm(ev));
      });
    });
    effect(() => {
      const text = this.notes()?.text ?? '';
      untracked(() => this.notesDraft.set(text));
    });
  }

  // ── Form edits ─────────────────────────────────────────────────────────

  private update(mutate: (f: FormState) => void): void {
    const f = this.form();
    if (!f || !this.canEdit()) return;
    const next: FormState = { status: f.status, group: { ...f.group }, individual: structuredClone(f.individual) };
    mutate(next);
    if (next.status === 'todo') next.status = 'in_progress';
    this.form.set(next);
    this.dirty = true;
    if (!this.ev()?.locked) this.scheduleAutosave();
  }

  protected setGroup(criterionId: string, raw: string | number | null | undefined): void {
    const value = toNumber(raw);
    this.update((f) => {
      if (value === null) delete f.group[criterionId];
      else f.group[criterionId] = value;
    });
  }

  protected setGroupNA(c: Criterion, na: boolean): void {
    this.update((f) => {
      if (na) f.group[c.id] = null;
      else delete f.group[c.id];
    });
  }

  protected setIndividual(email: string, criterionId: string, raw: string | number | null | undefined): void {
    const value = toNumber(raw);
    this.update((f) => {
      const s = (f.individual[email] ??= { absent: false, criteria: {} });
      if (value === null) delete s.criteria[criterionId];
      else s.criteria[criterionId] = value;
    });
  }

  protected setAbsent(email: string, absent: boolean): void {
    this.update((f) => {
      (f.individual[email] ??= { absent: false, criteria: {} }).absent = absent;
    });
  }

  protected setTeamAbsent(absent: boolean): void {
    this.update((f) => {
      f.status = absent ? 'team_absent' : 'in_progress';
    });
  }

  // ── Persistence ────────────────────────────────────────────────────────

  private input(): ScoresInput | null {
    const f = this.form();
    return f ? { status: f.status, groupScores: f.group, individualScores: f.individual } : null;
  }

  private scheduleAutosave(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), AUTOSAVE_MS);
  }

  /** Draft save; not awaited: offline, the write is queued by Firestore. */
  private flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const ev = this.ev();
    const k = this.key();
    const input = this.input();
    if (!this.dirty || !ev || !k || !input || ev.locked) return;
    this.dirty = false;
    this.repo.saveDraft(k.eid, ev, input).catch((err) => void this.ui.error(err));
  }

  protected async validate(): Promise<void> {
    const ev = this.ev();
    const k = this.key();
    const input = this.input();
    if (!ev || !k || !input || this.issues().length > 0) return;
    const ok = await this.ui.confirm({
      header: 'Valider l’évaluation ?',
      message: 'Une fois validée, l’évaluation est verrouillée : seule la coordination pourra la modifier.',
      confirmText: 'Valider',
    });
    if (!ok) return;
    if (this.timer) clearTimeout(this.timer);
    this.dirty = false;
    const status: EvaluationStatus = input.status === 'team_absent' ? 'team_absent' : 'done';
    // Not awaited when offline: the lock is applied locally and synchronised later.
    this.repo.validate(k.eid, ev, { ...input, status }).catch((err) => void this.ui.error(err));
    void this.ui.success('Évaluation validée.');
  }

  protected async reopen(): Promise<void> {
    const ev = this.ev();
    const k = this.key();
    if (!ev || !k) return;
    const reason = await this.ui.prompt({
      header: 'Rouvrir l’évaluation',
      message: 'Motif (journal d’audit, communiqué à l’évaluateur) :',
      required: true,
      multiline: true,
    });
    if (reason) await this.ui.busy(() => this.repo.reopen(k.eid, ev, reason), { success: 'Évaluation rouverte.' });
  }

  protected cancelCorrection(): void {
    const ev = this.ev();
    this.correcting.set(false);
    if (ev) this.form.set(cloneForm(ev));
  }

  protected async saveCorrection(): Promise<void> {
    const ev = this.ev();
    const k = this.key();
    const input = this.input();
    if (!ev || !k || !input) return;
    if (this.issues().length > 0) {
      const go = await this.ui.confirm({
        header: 'Évaluation incomplète',
        message: 'Des notes manquent. Enregistrer quand même ?',
        confirmText: 'Enregistrer',
      });
      if (!go) return;
    }
    const reason = await this.ui.prompt({
      header: 'Motif de la correction',
      message: 'Enregistré dans le journal d’audit.',
      required: true,
      multiline: true,
    });
    if (!reason) return;
    await this.ui.busy(() => this.repo.correct(k.eid, ev, { ...input, locked: ev.locked }, reason), {
      success: 'Correction enregistrée.',
    });
  }

  protected async staffStatus(status: EvaluationStatus): Promise<void> {
    const ev = this.ev();
    const k = this.key();
    const f = this.form();
    if (!ev || !k || !f || f.status === status) return;
    if (ev.locked && this.correcting()) {
      this.form.set({ ...f, status });
      return;
    }
    const reason =
      status === 'evaluator_absent'
        ? await this.ui.prompt({ header: 'Évaluateur absent', message: 'Motif (facultatif) :' })
        : null;
    this.form.set({ ...f, status });
    await this.ui.busy(() => this.repo.setStatus(k.eid, ev, status, reason));
  }

  // ── Notes and advice ───────────────────────────────────────────────────

  protected async saveNotes(): Promise<void> {
    const k = this.key();
    if (k)
      await this.ui.busy(() => this.repo.saveNotes(k.eid, k.id, this.notesDraft()), { success: 'Notes enregistrées.' });
  }

  protected readonly myAdvice = computed(() =>
    (this.advice() ?? [])
      .filter((a) => a.evaluatorEmail === this.session.email())
      .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0)),
  );

  protected async sendAdvice(): Promise<void> {
    const ev = this.ev();
    const k = this.key();
    const text = this.adviceText().trim();
    if (!ev || !k || !text) return;
    const done = await this.ui.busy(
      () =>
        this.teams
          .addAdvice(k.eid, ev.teamId, {
            text: text.slice(0, 4000),
            evaluatorName: this.session.displayName(),
            evaluationId: ev.id,
            stage: ev.stage,
          })
          .then(() => true),
      { success: 'Conseil publié pour l’équipe.' },
    );
    if (done) this.adviceText.set('');
  }

  protected async deleteAdvice(adviceId: string): Promise<void> {
    const ev = this.ev();
    const k = this.key();
    if (!ev || !k) return;
    if (await this.ui.confirm({ header: 'Supprimer ce conseil ?', confirmText: 'Supprimer', destructive: true })) {
      await this.ui.busy(() => this.teams.deleteAdvice(k.eid, ev.teamId, adviceId));
    }
  }

  ngOnDestroy(): void {
    this.flush();
  }
}
