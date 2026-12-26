import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
  type OnDestroy,
} from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { catchError, of, switchMap } from 'rxjs';

import { live } from '../../core/data/edition-data.service';
import { EvaluationsRepository, type ScoresInput } from '../../core/data/evaluations.repository';
import { TeamsRepository } from '../../core/data/teams.repository';
import type { DocWithMeta } from '../../core/firebase/firestore-utils';
import { evaluationIssueLabel } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import { stageGrade, validateEvaluation, weightedScore } from '../../domain/grading';
import {
  fullName,
  type Criterion,
  type Evaluation,
  type EvaluationStatus,
  type IndividualScore,
  type ScoreMap,
} from '../../domain/models';
import { StepperComponent } from '../../shared/ds';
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

type Tab = 'group' | 'individual' | 'notes';
type Run = 'normal' | 'team_absent' | 'evaluator_absent';

/** Quick scores offered under the next criterion to grade, as shares of the maximum. */
const QUICK = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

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
  imports: [FormsModule, StepperComponent, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button [defaultHref]="session.isStaff() ? '/app/admin/evaluations' : '/app/evaluations'"
        /></ion-buttons>
        <ion-title>{{ ev()?.teamName || 'Évaluation' }}</ion-title>
        @if (ev()) {
          <ion-buttons slot="end">
            <ion-button (click)="openMenu()" aria-label="Plus d’actions sur l’évaluation"
              ><ion-icon slot="icon-only" name="ellipsis-horizontal"
            /></ion-button>
          </ion-buttons>
        }
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        @if (doc() === undefined) {
          <ion-skeleton-text animated style="height: 160px; border-radius: 18px" />
        } @else if (ev(); as e) {
          <p class="ds-lead">
            {{ e.stage | label: 'stage' }} · {{ e.scheduledAt ? (e.scheduledAt | frDate) : 'Horaire à confirmer'
            }}{{ e.room ? ' · ' + e.room : '' }}
            @if (!isMine()) {
              <br />Évaluateur : {{ e.evaluatorName || e.evaluatorEmail }}
            }
          </p>

          @if (form(); as f) {
            @if (summary()) {
              <!-- Validated: a readable summary instead of a greyed-out grid -->
              <div class="ds-done-band" role="status">
                <ion-icon name="checkmark-circle" aria-hidden="true" />
                <span
                  >{{ f.status === 'team_absent' ? 'Équipe absente · validée' : 'Validée' }}
                  {{ e.validatedAt ? 'le ' + (e.validatedAt | frDate) : '' }} · verrouillée</span
                >
              </div>
              @if (f.status !== 'team_absent') {
                <section class="ds-card ds-card--pad">
                  <div class="ds-total">
                    <span>Note de groupe</span>
                    <strong>{{ groupScore() | grade }}</strong>
                  </div>
                  <h3 class="ds-label">Individuel</h3>
                  <ul class="ds-list ds-list--flat">
                    @for (m of members(); track m.email) {
                      <li class="ds-row">
                        <app-avatar [name]="m.name" />
                        <span class="ds-row__main">
                          <span class="ds-row__title">{{ m.name }}</span>
                          @if (!f.individual[m.email]?.absent) {
                            <span class="ds-row__sub">Note de l’étape : {{ preview()[m.email]?.stage | grade }}</span>
                          }
                        </span>
                        @if (f.individual[m.email]?.absent) {
                          <span class="ds-badge ds-badge--danger">Absent</span>
                        } @else {
                          <strong class="ds-score">{{ preview()[m.email]?.individual | grade }}</strong>
                        }
                      </li>
                    }
                  </ul>
                </section>
              } @else {
                <div class="ds-card ds-card--pad">
                  <p class="ds-prewrap" style="margin: 0">
                    Aucun membre de l’équipe ne s’est présenté : le passage est clos sans note.
                  </p>
                </div>
              }
              @if (myAdvice().length > 0) {
                <h2 class="ds-sec">Conseils publiés pour l’équipe</h2>
                <div class="stack">
                  @for (a of myAdvice(); track a.id) {
                    <article class="ds-card ds-card--pad">
                      <p class="ds-advice">{{ a.text }}</p>
                      <span class="ds-row__sub">{{ a.at | frDate }}</span>
                    </article>
                  }
                </div>
              }
              @if (canSeeNotes() && notesDraft()) {
                <h2 class="ds-sec">Notes internes</h2>
                <div class="ds-card ds-card--pad">
                  <p class="ds-advice">{{ notesDraft() }}</p>
                </div>
              }
              <p class="ds-note">
                <ion-icon name="lock-closed-outline" aria-hidden="true" />
                {{
                  session.isStaff()
                    ? 'Pour corriger ou rouvrir la grille, utilisez le menu ⋯ (motif obligatoire, tracé dans le journal).'
                    : 'Une erreur ? Seule la coordination peut rouvrir la grille.'
                }}
              </p>
            } @else if (f.status === 'team_absent' || f.status === 'evaluator_absent') {
              <div class="ds-card ds-empty">
                <div class="ds-empty__ill"><ion-icon name="person-remove-outline" aria-hidden="true" /></div>
                <h3>{{ f.status | label: 'evaluationStatus' }}</h3>
                <p>
                  {{
                    f.status === 'team_absent'
                      ? 'Aucune note à saisir. Validez pour clore le passage.'
                      : 'Ce passage n’est pas compté : la coordination le réaffecte.'
                  }}
                </p>
                @if (canChangeRun()) {
                  <ion-button fill="outline" (click)="setRun('normal')">Revenir au passage normal</ion-button>
                }
              </div>
            } @else {
              <div class="ds-seg" role="tablist" aria-label="Parties de la grille">
                <button type="button" role="tab" [attr.aria-selected]="tab() === 'group'" (click)="tab.set('group')">
                  Groupe · {{ groupProgress().filled }}/{{ groupProgress().total }}
                </button>
                <button
                  type="button"
                  role="tab"
                  [attr.aria-selected]="tab() === 'individual'"
                  (click)="tab.set('individual')"
                >
                  Individuel · {{ doneMembers() }}/{{ members().length }}
                </button>
                <button type="button" role="tab" [attr.aria-selected]="tab() === 'notes'" (click)="tab.set('notes')">
                  Remarques
                </button>
              </div>

              @switch (tab()) {
                @case ('group') {
                  <p class="ds-small ds-muted" style="margin: 0 2px 10px">
                    Critères de groupe · {{ weights().group * 100 }} % de la note de l’étape
                  </p>
                  <div class="stack">
                    @for (c of groupCriteria(); track c.id; let i = $index) {
                      <section class="ds-card ds-crit" [class.ds-crit--set]="f.group[c.id] !== undefined">
                        <div class="ds-crit__head">
                          <h3>{{ c.label }}</h3>
                          <span>{{ i + 1 }} sur {{ groupCriteria().length }}</span>
                        </div>
                        @if (c.description) {
                          <p class="ds-crit__desc">{{ c.description }}</p>
                        }
                        @if (f.group[c.id] === null) {
                          <div class="ds-crit__na">
                            Non applicable
                            @if (canEdit()) {
                              <button type="button" class="ds-chip" (click)="setGroupNA(c, false)">Noter</button>
                            }
                          </div>
                        } @else {
                          <app-stepper
                            [label]="c.label"
                            [max]="maxGrade()"
                            [step]="0.25"
                            [disabled]="!canEdit()"
                            [value]="f.group[c.id] ?? null"
                            (valueChange)="setGroupValue(c.id, $event)"
                          />
                          @if (canEdit() && (quickGroup() === c.id || c.optional)) {
                            <div class="ds-quick" role="group" [attr.aria-label]="'Notes rapides : ' + c.label">
                              @if (quickGroup() === c.id) {
                                @for (q of quick(); track q) {
                                  <button type="button" class="ds-chip" (click)="setGroupValue(c.id, q)">
                                    {{ q }}
                                  </button>
                                }
                              }
                              @if (c.optional) {
                                <button type="button" class="ds-chip" (click)="setGroupNA(c, true)">
                                  Non applicable
                                </button>
                              }
                            </div>
                          }
                        }
                      </section>
                    }
                  </div>
                }

                @case ('individual') {
                  <div class="ds-people" role="tablist" aria-label="Étudiants">
                    @for (m of members(); track m.email) {
                      <button
                        type="button"
                        role="tab"
                        class="ds-person"
                        [class.ds-person--done]="memberDone(m.email)"
                        [attr.aria-selected]="currentEmail() === m.email"
                        [attr.aria-label]="m.name + (memberDone(m.email) ? ', fait' : '')"
                        (click)="currentEmail.set(m.email)"
                      >
                        <app-avatar [name]="m.name" />
                        <span>{{ m.first }}</span>
                      </button>
                    }
                  </div>

                  @if (current(); as m) {
                    <section class="ds-card ds-card--pad">
                      <div class="ds-invite__who">
                        <app-avatar [name]="m.name" class="initials--lg" />
                        <div class="ds-row__main">
                          <span class="ds-row__title">{{ m.name }}</span>
                          <span class="ds-row__sub">{{ m.program || 'Programme non renseigné' }}</span>
                        </div>
                        <ion-toggle
                          [checked]="!!f.individual[m.email]?.absent"
                          [disabled]="!canEdit()"
                          (ionChange)="setAbsent(m.email, $event.detail.checked)"
                          >Absent</ion-toggle
                        >
                      </div>
                    </section>
                    @if (!f.individual[m.email]?.absent) {
                      <p class="ds-small ds-muted" style="margin: 14px 2px 10px">
                        Critères individuels · {{ weights().individual * 100 }} % de la note de l’étape
                      </p>
                      <div class="stack">
                        @for (c of individualCriteria(); track c.id) {
                          <section
                            class="ds-card ds-crit"
                            [class.ds-crit--set]="f.individual[m.email]?.criteria?.[c.id] !== undefined"
                          >
                            <div class="ds-crit__head">
                              <h3>{{ c.label }}</h3>
                            </div>
                            @if (c.description) {
                              <p class="ds-crit__desc">{{ c.description }}</p>
                            }
                            <app-stepper
                              [label]="c.label + ' — ' + m.name"
                              [max]="maxGrade()"
                              [step]="0.25"
                              [disabled]="!canEdit()"
                              [value]="f.individual[m.email]?.criteria?.[c.id] ?? null"
                              (valueChange)="setIndividualValue(m.email, c.id, $event)"
                            />
                            @if (canEdit() && quickIndividual() === c.id) {
                              <div class="ds-quick" role="group" [attr.aria-label]="'Notes rapides : ' + c.label">
                                @for (q of quick(); track q) {
                                  <button type="button" class="ds-chip" (click)="setIndividualValue(m.email, c.id, q)">
                                    {{ q }}
                                  </button>
                                }
                              </div>
                            }
                          </section>
                        }
                      </div>
                      <p class="ds-subtotal">
                        Individuel : <strong>{{ preview()[m.email]?.individual | grade }}</strong> · Note de l’étape :
                        <strong>{{ preview()[m.email]?.stage | grade }}</strong> / {{ maxGrade() }}
                      </p>
                    } @else {
                      <p class="ds-note">
                        <ion-icon name="person-remove-outline" aria-hidden="true" />
                        Absent : aucun critère à noter pour {{ m.first }}.
                      </p>
                    }
                  }
                }

                @case ('notes') {
                  @if (isMine() && !session.readOnly()) {
                    <h2 class="ds-sec" style="margin-top: 0">Conseils pour l’équipe</h2>
                    <div class="ds-card ds-card--pad">
                      <ion-textarea
                        fill="outline"
                        [autoGrow]="true"
                        [rows]="3"
                        [maxlength]="4000"
                        aria-label="Conseil pour l’équipe"
                        placeholder="Un conseil pour la suite du projet…"
                        [(ngModel)]="adviceText"
                      />
                      <div class="ds-field-foot">
                        <span>Visible par l’équipe dès la publication</span>
                        <span>{{ adviceText().length }} / 4000</span>
                      </div>
                      <ion-button
                        class="ds-block"
                        fill="outline"
                        expand="block"
                        [disabled]="!adviceText().trim()"
                        (click)="sendAdvice()"
                        ><ion-icon slot="start" name="send-outline" />Publier le conseil</ion-button
                      >
                    </div>
                    @for (a of myAdvice(); track a.id) {
                      <article class="ds-card ds-card--pad" style="margin-top: 10px">
                        <p class="ds-advice">{{ a.text }}</p>
                        <div class="ds-row__end-line">
                          <span class="ds-row__sub">Publié · {{ a.at | frDate }}</span>
                          <ion-button size="small" fill="clear" color="danger" (click)="deleteAdvice(a.id)"
                            >Supprimer</ion-button
                          >
                        </div>
                      </article>
                    }
                  }

                  @if (canSeeNotes()) {
                    <h2 class="ds-sec">Notes internes</h2>
                    <div class="ds-card ds-card--pad">
                      <ion-textarea
                        fill="outline"
                        [autoGrow]="true"
                        [rows]="3"
                        aria-label="Notes internes"
                        placeholder="Observations pour le jury et la coordination…"
                        [value]="notesDraft()"
                        [readonly]="!canEditNotes()"
                        (ionInput)="notesDraft.set($event.detail.value ?? '')"
                      />
                      <div class="ds-field-foot">
                        <span>Visibles seulement par vous et la coordination</span>
                      </div>
                      @if (canEditNotes() && notesDirty()) {
                        <ion-button class="ds-block" fill="outline" expand="block" (click)="saveNotes()"
                          >Enregistrer les notes</ion-button
                        >
                      }
                    </div>
                  }

                  @if (issues().length > 0 && canEdit()) {
                    <h2 class="ds-sec">À compléter avant validation</h2>
                    <ul class="ds-issues ds-card ds-card--pad">
                      @for (i of issues().slice(0, 8); track $index) {
                        <li>{{ i }}</li>
                      }
                      @if (issues().length > 8) {
                        <li>… et {{ issues().length - 8 | counted: 'autre' }}</li>
                      }
                    </ul>
                  }
                }
              }
            }
          }

          <ion-modal
            class="ds-sheet"
            [isOpen]="runOpen()"
            [initialBreakpoint]="1"
            [breakpoints]="[0, 1]"
            (didDismiss)="runOpen.set(false)"
          >
            <ng-template>
              <div class="ds-sheet__body">
                <h2>Déroulement du passage</h2>
                <p>À indiquer seulement si le passage n’a pas eu lieu normalement.</p>
                <div class="ds-choices" role="radiogroup" aria-label="Déroulement du passage">
                  @for (o of runOptions(); track o.value) {
                    <button
                      type="button"
                      role="radio"
                      class="ds-choice"
                      [attr.aria-checked]="runChoice() === o.value"
                      (click)="runChoice.set(o.value)"
                    >
                      <span class="ds-choice__dot" aria-hidden="true"></span>
                      <span class="ds-row__main">
                        <span class="ds-row__title">{{ o.label }}</span>
                        <span class="ds-row__sub">{{ o.sub }}</span>
                      </span>
                    </button>
                  }
                </div>
                @if (!session.isStaff()) {
                  <p class="ds-note">
                    <ion-icon name="information-circle-outline" aria-hidden="true" />
                    Vous ne pouvez pas évaluer ce passage ? Prévenez la coordination : elle le réaffecte.
                  </p>
                }
                <ion-button class="ds-block" expand="block" (click)="applyRun()">Enregistrer</ion-button>
              </div>
            </ng-template>
          </ion-modal>
        } @else {
          <div class="ds-card ds-empty">
            <div class="ds-empty__ill"><ion-icon name="lock-closed-outline" aria-hidden="true" /></div>
            <h3>Évaluation non accessible</h3>
            <p>Elle n’existe plus ou ne vous est pas affectée.</p>
          </div>
        }
      </div>
    </ion-content>

    @if (ev(); as e) {
      @if (form(); as f) {
        @if (summary()) {
          @if (session.isStaff() && !session.readOnly()) {
            <ion-footer class="ds-footbar">
              <div class="ds-savebar">
                <span class="ds-savebar__text">Grille verrouillée</span>
                <ion-button fill="outline" (click)="correcting.set(true)">Corriger</ion-button>
                <ion-button fill="outline" color="warning" (click)="reopen()">Rouvrir</ion-button>
              </div>
            </ion-footer>
          }
        } @else if (correcting()) {
          <ion-footer class="ds-footbar">
            <div class="ds-savebar">
              <span class="ds-savebar__text"><strong>Correction</strong><br />Motif demandé à l’enregistrement</span>
              <ion-button fill="clear" (click)="cancelCorrection()">Annuler</ion-button>
              <ion-button color="warning" (click)="saveCorrection()">Enregistrer</ion-button>
            </div>
          </ion-footer>
        } @else if (canEdit()) {
          <ion-footer class="ds-footbar">
            <div class="ds-savebar">
              <span class="ds-savebar__text">
                @if (f.status === 'team_absent' || f.status === 'evaluator_absent') {
                  <strong>{{ f.status | label: 'evaluationStatus' }}</strong>
                } @else if (tab() === 'individual' && current(); as m) {
                  <strong>{{ m.first }}</strong> ·
                  {{
                    f.individual[m.email]?.absent
                      ? 'absent'
                      : filledFor(m.email) + ' sur ' + individualCriteria().length + ' critères'
                  }}
                } @else {
                  Note de groupe{{ tab() === 'group' ? ' (provisoire)' : '' }}
                  <strong class="ds-savebar__big">{{ provisionalGroup() | grade }} / {{ maxGrade() }}</strong>
                  @if (tab() === 'notes') {
                    {{
                      issues().length
                        ? (issues().length | counted: 'point à compléter' : 'points à compléter')
                        : 'Tout est rempli'
                    }}
                  }
                }
                <span class="ds-sync">
                  <ion-icon
                    aria-hidden="true"
                    [name]="doc()?.pendingWrites ? 'phone-portrait-outline' : 'cloud-done-outline'"
                  />
                  {{ doc()?.pendingWrites ? 'Enregistré sur l’appareil' : 'Synchronisé' }}
                </span>
              </span>
              @if (tab() === 'individual' && f.status !== 'team_absent' && f.status !== 'evaluator_absent') {
                <ion-button (click)="next()">Suivant</ion-button>
              } @else {
                <ion-button (click)="validate()" [disabled]="issues().length > 0 || f.status === 'evaluator_absent'"
                  >Valider</ion-button
                >
              }
            </div>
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
  private readonly router = inject(Router);
  private readonly content = viewChild(IonContent);

  protected readonly tab = signal<Tab>('group');
  protected readonly runOpen = signal(false);
  protected readonly runChoice = signal<Run>('normal');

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
      .map(([email, m]) => ({ email, name: fullName(m), first: m.firstName || fullName(m), program: m.program }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );

  /** The student shown in the « Individuel » tab, one at a time. */
  protected readonly currentEmail = linkedSignal<string | null>(() => this.members()[0]?.email ?? null);
  protected readonly current = computed(() => this.members().find((m) => m.email === this.currentEmail()) ?? null);

  /** Locked and not being corrected: the summary replaces the grid. */
  protected readonly summary = computed(() => !!this.ev()?.locked && !this.correcting());

  protected readonly quick = computed(() => QUICK.map((q) => Math.round(q * this.maxGrade() * 4) / 4));

  protected readonly groupProgress = computed(() => {
    const f = this.form();
    const criteria = this.groupCriteria();
    const filled = f ? criteria.filter((c) => f.group[c.id] !== undefined).length : 0;
    return { filled, total: criteria.length };
  });

  /** First group criterion still to grade: the quick scores show under it. */
  protected readonly quickGroup = computed(() => {
    const f = this.form();
    return f ? (this.groupCriteria().find((c) => f.group[c.id] === undefined)?.id ?? null) : null;
  });

  protected readonly quickIndividual = computed(() => {
    const f = this.form();
    const email = this.currentEmail();
    const scores = email ? f?.individual[email]?.criteria : undefined;
    return scores ? (this.individualCriteria().find((c) => scores[c.id] === undefined)?.id ?? null) : null;
  });

  protected readonly doneMembers = computed(() => this.members().filter((m) => this.memberDone(m.email)).length);

  protected readonly canChangeRun = computed(
    () => !this.session.readOnly() && (this.canEdit() || (this.session.isStaff() && !this.ev()?.locked)),
  );

  protected readonly runOptions = computed(() => [
    { value: 'normal' as Run, label: 'Passage normal', sub: 'Les notes se saisissent dans la grille' },
    { value: 'team_absent' as Run, label: 'Équipe absente', sub: 'Aucun membre ne s’est présenté' },
    ...(this.session.isStaff()
      ? [{ value: 'evaluator_absent' as Run, label: 'Évaluateur absent', sub: 'Le passage n’est pas compté' }]
      : []),
  ]);

  protected readonly groupScore = computed(() => {
    const f = this.form();
    return f ? weightedScore(f.group, this.groupCriteria()) : null;
  });

  /** Group score over the criteria graded so far, shown while grading. */
  protected readonly provisionalGroup = computed(() => {
    const f = this.form();
    if (!f) return null;
    const graded = this.groupCriteria().filter((c) => f.group[c.id] !== undefined);
    return graded.length ? weightedScore(f.group, graded) : null;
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

  protected filledFor(email: string): number {
    const scores = this.form()?.individual[email]?.criteria ?? {};
    return this.individualCriteria().filter((c) => scores[c.id] !== undefined && scores[c.id] !== null).length;
  }

  protected memberDone(email: string): boolean {
    const s = this.form()?.individual[email];
    return !!s && (s.absent || this.filledFor(email) === this.individualCriteria().length);
  }

  /** Next student, then the « Remarques » tab after the last one. */
  protected next(): void {
    const list = this.members();
    const i = list.findIndex((m) => m.email === this.currentEmail());
    if (i >= 0 && i < list.length - 1) this.currentEmail.set(list[i + 1].email);
    else this.tab.set('notes');
    void this.content()?.scrollToTop(200);
  }

  protected async openMenu(): Promise<void> {
    const ev = this.ev();
    if (!ev) return;
    type Action = 'team' | 'run' | 'correct' | 'reopen';
    const staff = this.session.isStaff() && !this.session.readOnly();
    const items: { value: Action; label: string; icon?: string; destructive?: boolean }[] = [
      { value: 'team', label: 'Voir l’équipe', icon: 'people-outline' },
    ];
    if (this.canChangeRun())
      items.push({ value: 'run', label: 'Déroulement du passage', icon: 'alert-circle-outline' });
    if (staff && ev.locked && !this.correcting()) {
      items.push({ value: 'correct', label: 'Corriger les notes', icon: 'create-outline' });
      items.push({ value: 'reopen', label: 'Rouvrir la grille', icon: 'lock-open-outline' });
    }
    const choice = await this.ui.menu({ header: ev.teamName, items });
    if (choice === 'team') void this.router.navigate(['/app/supervision', ev.teamId]);
    if (choice === 'run') {
      const status = this.form()?.status;
      this.runChoice.set(status === 'team_absent' || status === 'evaluator_absent' ? status : 'normal');
      this.runOpen.set(true);
    }
    if (choice === 'correct') this.correcting.set(true);
    if (choice === 'reopen') await this.reopen();
  }

  protected async applyRun(): Promise<void> {
    this.runOpen.set(false);
    await this.setRun(this.runChoice());
  }

  protected async setRun(run: Run): Promise<void> {
    const f = this.form();
    if (!f) return;
    const current: Run = f.status === 'team_absent' || f.status === 'evaluator_absent' ? f.status : 'normal';
    if (run === current) return;
    if (this.session.isStaff()) {
      await this.staffStatus(run === 'normal' ? 'in_progress' : run);
    } else if (run !== 'evaluator_absent') {
      this.setTeamAbsent(run === 'team_absent');
    }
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

  protected setGroupValue(criterionId: string, value: number | null): void {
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

  protected setIndividualValue(email: string, criterionId: string, value: number | null): void {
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
