import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import { ExportService, stamp, type SheetSpec } from '../../../core/export/export.service';
import {
  ALERT_LINKS,
  alertLabel,
  compositionIssueLabel,
  EVALUATION_STATUS_LABELS,
  INVITATION_STATUS_LABELS,
  PHASE_LABELS,
  ROLE_LABELS,
  STAGE_LABELS,
  WORKSHOP_KIND_LABELS,
} from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import type { CompositionIssueCode } from '../../../domain/composition';
import { validateEditionSettings } from '../../../domain/edition-defaults';
import { computeDashboard, type AlertCode, type DashboardKpis } from '../../../domain/kpi';
import {
  EDITION_PHASES,
  EDITION_ROLES,
  type Edition,
  EVALUATION_STAGES,
  EVALUATION_STATUSES,
  type EditionPhase,
  type WorkshopKind,
} from '../../../domain/models';
import { clock } from '../../../shared/clock';
import { MeButtonComponent } from '../../../shared/ds';
import { formatDate, formatGrade, formatPercent } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { VIZ, type BarRow, type ColumnRow, type MeterRow, type PartRow, type SplitPart } from '../../../shared/viz';

const ALERT_ICONS = {
  danger: 'alert-circle-outline',
  warning: 'warning-outline',
  info: 'information-circle-outline',
} as const;
const shortDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const ALERT_TAGS = { danger: 'Urgent', warning: 'À surveiller', info: 'Info' } as const;

/** What to do about each alert, under its count in « À traiter ». */
const ALERT_HINTS: Record<AlertCode, string> = {
  students_without_team: 'Affectation automatique possible',
  non_compliant_teams: 'Voir ce qui manque à chaque équipe',
  teams_without_supervisor: 'Choisir un encadrant',
  teams_without_sheet: 'Rappeler aux équipes de la compléter',
  booking_conflicts: 'Déplacer le rendez-vous ou l’atelier',
  teams_over_booking_limit: 'Voir leurs rendez-vous',
  low_attendance: 'Voir les feuilles de présence',
  overdue_evaluations: 'Relancer les évaluateurs',
  teams_without_jury: 'Affecter des évaluateurs',
  inactive_accounts: 'Envoyer un rappel',
  results_outdated: 'Recalculer et republier',
  pending_invitations_after_deadline: 'Voir les équipes',
};

/** Alerts that lead straight to the action rather than to the list. */
const ALERT_ACTIONS: Partial<Record<AlertCode, string>> = {
  students_without_team: '/app/admin/teams/auto',
  inactive_accounts: '/app/admin/broadcast?to=notActivated',
};

const DEADLINES: readonly { key: keyof Edition['dates']; label: string }[] = [
  { key: 'registrationOpensAt', label: 'Ouverture des inscriptions' },
  { key: 'registrationDeadline', label: 'Clôture' },
  { key: 'sheetDeadline', label: 'Fiches projet' },
  { key: 'challengeStart', label: 'Début du Challenge' },
  { key: 'challengeEnd', label: 'Fin du Challenge' },
];
const deadlineDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

interface Tile {
  label: string;
  link: string;
  value: string | number;
  unit?: string;
  sub: string;
  ratio: number | null;
}

@Component({
  selector: 'app-dashboard',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, ...VIZ, StatusBannerComponent],
  template: `
    <ion-header class="ds-header-hero">
      <ion-toolbar>
        <ion-title>Pilotage</ion-title>
        <ion-buttons slot="end">
          <ion-button
            (click)="openExports()"
            [disabled]="!kpis()"
            title="Exporter les indicateurs"
            aria-label="Exporter les indicateurs"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
          <app-me-button />
        </ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content class="viz">
      <div class="page page--dash">
        @if (!kpis()) {
          <div class="ds-kpis" role="status" aria-label="Chargement des indicateurs">
            @for (i of [1, 2, 3, 4]; track i) {
              <div class="ds-kpi">
                <ion-skeleton-text [animated]="true" style="width: 60%" />
                <ion-skeleton-text [animated]="true" style="width: 40%; height: 30px" />
                <ion-skeleton-text [animated]="true" style="width: 80%" />
              </div>
            }
          </div>
        } @else {
          @let k = kpis()!;
          @let e = session.edition()!;

          <!-- Edition: phase and the next deadline -->
          <section class="ds-welcome ds-pilot" aria-labelledby="pilot-title">
            <h2 id="pilot-title">{{ e.name }}</h2>
            <p>{{ phaseStep() }}</p>
            <ol class="ds-phase" aria-hidden="true">
              @for (p of phaseTrack(); track p.id) {
                <li [class.is-done]="p.state === 'done'" [class.is-current]="p.state === 'current'"></li>
              }
            </ol>
            <div class="ds-pilot__foot">
              <span>{{ deadlineText() }}</span>
              @if (!session.readOnly()) {
                <button type="button" class="ds-pilot__link" (click)="openPhase()">
                  Changer de phase<ion-icon name="chevron-forward-outline" aria-hidden="true" />
                </button>
              }
            </div>
          </section>

          <!-- What needs doing, first -->
          <section class="ds-card ds-lift ds-todo" aria-labelledby="todo-title">
            <div class="ds-todo__head">
              <h3 id="todo-title">À traiter</h3>
              @if (criticalAlerts(); as n) {
                <span class="ds-badge ds-badge--danger">{{ count(n, 'urgent', 'urgents') }}</span>
              }
            </div>
            <ul class="ds-list ds-list--flat">
              @for (a of k.alerts; track a.code) {
                <li>
                  <a class="ds-row" [routerLink]="alertLink(a.code)">
                    <span [class]="'ds-row__icon ds-row__icon--' + a.severity"
                      ><ion-icon [name]="alertIcons[a.severity]" aria-hidden="true"
                    /></span>
                    <span class="ds-row__main">
                      <span class="ds-row__title">{{ alertText(a.code, a.count) }}</span>
                      <span class="ds-row__sub">{{ alertHints[a.code] }}</span>
                    </span>
                    <span class="sr-only">{{ alertTags[a.severity] }}</span>
                    <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
                  </a>
                </li>
              } @empty {
                <li class="ds-row">
                  <span class="ds-row__icon ds-row__icon--ok"
                    ><ion-icon name="checkmark-circle-outline" aria-hidden="true"
                  /></span>
                  <span class="ds-row__main">
                    <span class="ds-row__title">Rien à traiter</span>
                    <span class="ds-row__sub">Aucun point d’attention pour le moment.</span>
                  </span>
                </li>
              }
            </ul>
          </section>

          <!-- Four headline numbers -->
          <div class="ds-kpis ds-kpis--pilot">
            @for (t of tiles(); track t.label) {
              <a class="ds-kpi ds-kpi--link" [routerLink]="t.link">
                <span class="ds-kpi__label">{{ t.label }}</span>
                <span class="ds-kpi__value"
                  >{{ t.value }}
                  @if (t.unit) {
                    <small> {{ t.unit }}</small>
                  }
                </span>
                <span class="ds-kpi__sub">{{ t.sub }}</span>
                <span class="ds-meter" aria-hidden="true"><span [style.width.%]="(t.ratio ?? 0) * 100"></span></span>
              </a>
            }
          </div>

          <h2 class="dash-section">Détails</h2>
          <div class="dash-top">
            <!-- Alerts -->
            <section class="panel dash-card">
              <div class="dash-card__head">
                <h3>Points d’attention</h3>
                @if (criticalAlerts(); as n) {
                  <ion-badge color="danger">{{ count(n, 'critique', 'critiques') }}</ion-badge>
                }
              </div>
              @for (a of k.alerts; track a.code) {
                <a [class]="'alert-row alert-row--' + a.severity" [routerLink]="alertLinks[a.code]">
                  <ion-icon [name]="alertIcons[a.severity]" aria-hidden="true" />
                  <span class="alert-row__text"
                    >{{ alertText(a.code, a.count) }}
                    <span class="alert-row__tag">{{ alertTags[a.severity] }}</span></span
                  >
                  <ion-icon name="chevron-forward-outline" color="medium" aria-hidden="true" />
                </a>
              } @empty {
                <div class="empty">
                  <ion-icon name="checkmark-circle-outline" color="success" aria-hidden="true" />
                  <p>Tout est en ordre : aucun point d’attention.</p>
                </div>
              }
            </section>

            <div class="dash-stack">
              <section class="panel dash-card">
                <div class="dash-card__head"><h3>Avancement</h3></div>
                <app-meter-list [rows]="keyRates()" [split]="true" />
              </section>

              <section class="panel dash-card dash-grow">
                <div class="dash-card__head">
                  <h3>Rendez-vous par jour</h3>
                  <span>réservés / publiés</span>
                </div>
                @if (slotsByDay().length > 0) {
                  <ul class="viz-legend" aria-hidden="true">
                    <li><i class="viz-key"></i>Réservés</li>
                    <li><i class="viz-key viz-key--rest"></i>Libres</li>
                  </ul>
                  <app-column-chart [rows]="slotsByDay()" />
                } @else {
                  <p class="viz-empty">Aucun créneau publié.</p>
                }
              </section>
            </div>
          </div>

          <h2 class="dash-section">Étudiants et équipes</h2>
          <div class="dash-grid">
            <section class="panel dash-card">
              <div class="dash-card__head"><h3>Étudiants par formation</h3></div>
              <app-part-list [rows]="studentsByProgram()" partLabel="En équipe" restLabel="Sans équipe" />
              <dl class="dash-facts dash-facts--end">
                <div>
                  <dt>étudiants</dt>
                  <dd>{{ k.people.students }}</dd>
                </div>
                <div>
                  <dt>comptes activés</dt>
                  <dd>{{ k.people.activated }}</dd>
                </div>
                <div>
                  <dt>sans équipe</dt>
                  <dd>{{ k.people.withoutTeam }}</dd>
                </div>
              </dl>
            </section>

            <section class="panel dash-card">
              <div class="dash-card__head"><h3>Composition des équipes</h3></div>
              <div class="section-title">Taille</div>
              <app-bar-list [rows]="teamSizes()" [share]="true" empty="Aucune équipe." />
              <div class="section-title">Répartition par formation</div>
              <app-bar-list [rows]="compositions()" [ranked]="true" [share]="true" empty="Aucune équipe." />
            </section>

            <section class="panel dash-card">
              <div class="dash-card__head"><h3>Conformité et dépôts</h3></div>
              <div class="section-title">Règles non respectées</div>
              <app-bar-list [rows]="issueRows()" [ranked]="true" empty="Toutes les équipes respectent les règles." />
              <div class="section-title">Statut du dépôt</div>
              <app-bar-list [rows]="depositRows()" [share]="true" />
            </section>

            <section class="panel dash-card">
              <div class="dash-card__head"><h3>Suivi des équipes</h3></div>
              <dl class="dash-facts dash-facts--3">
                <div>
                  <dt>avec encadrant</dt>
                  <dd>{{ k.teams.withSupervisor }}</dd>
                </div>
                <div>
                  <dt>fiches complètes</dt>
                  <dd>{{ k.teams.sheetComplete }}</dd>
                </div>
                <div>
                  <dt>auto-générées</dt>
                  <dd>{{ k.teams.autoAssigned }}</dd>
                </div>
                <div>
                  <dt>finalistes</dt>
                  <dd>{{ k.teams.finalists }}</dd>
                </div>
                <div>
                  <dt>prix attribués</dt>
                  <dd>{{ k.teams.prizesAwarded }}</dd>
                </div>
                <div>
                  <dt>membres en moyenne</dt>
                  <dd>{{ k.teams.avgSize === null ? '—' : num(k.teams.avgSize) }}</dd>
                </div>
              </dl>
            </section>

            <section class="panel dash-card">
              <div class="dash-card__head"><h3>Invitations</h3></div>
              <app-bar-list [rows]="invitationRows()" [share]="true" />
            </section>

            <section class="panel dash-card">
              <div class="dash-card__head">
                <h3>Équipe pédagogique</h3>
                <span>rôles actifs</span>
              </div>
              <app-bar-list [rows]="staffRows()" />
            </section>

            <section class="panel dash-card dash-span-all">
              <div class="dash-card__head">
                <h3>Charge des encadrants</h3>
                <span>équipes encadrées</span>
              </div>
              <app-bar-list [rows]="supervisorRows()" [ranked]="true" [split]="true" empty="Aucun encadrant inscrit." />
            </section>
          </div>

          <h2 class="dash-section">Ateliers et rendez-vous</h2>
          <div class="dash-grid">
            <section class="panel dash-card">
              <div class="dash-card__head"><h3>Ateliers</h3></div>
              @if (k.workshops.next; as next) {
                <div class="dash-next">
                  <ion-icon name="calendar-outline" aria-hidden="true" />
                  <div>
                    Prochain
                    <strong>{{ next.title }}</strong>
                    {{ next.start | frDate: 'range' : next.end }}{{ next.room ? ' · ' + next.room : '' }}
                  </div>
                </div>
              }
              <div class="section-title">Par type</div>
              <app-bar-list [rows]="workshopKinds()" [ranked]="true" [share]="true" empty="Aucun atelier planifié." />
              <dl class="dash-facts dash-facts--end">
                <div>
                  <dt>au total</dt>
                  <dd>{{ k.workshops.total }}</dd>
                </div>
                <div>
                  <dt>à venir</dt>
                  <dd>{{ k.workshops.upcoming }}</dd>
                </div>
                <div>
                  <dt>passés</dt>
                  <dd>{{ k.workshops.past }}</dd>
                </div>
              </dl>
            </section>

            <section class="panel dash-card">
              <div class="dash-card__head"><h3>Rendez-vous experts</h3></div>
              <div class="section-title">Équipes par nombre de rendez-vous</div>
              <app-bar-list [rows]="bookingsPerTeam()" [share]="true" empty="Aucune équipe." />
              <div class="section-title">Par expert (réservés / créneaux)</div>
              <app-meter-list [rows]="expertRows()" empty="Aucun créneau publié." />
              <dl class="dash-facts dash-facts--end">
                <div>
                  <dt>équipes avec rendez-vous</dt>
                  <dd>{{ k.slots.teamsWithBooking }}</dd>
                </div>
                <div>
                  <dt>sans rendez-vous</dt>
                  <dd>{{ k.slots.teamsWithoutBooking }}</dd>
                </div>
                <div>
                  <dt>au-delà de la limite</dt>
                  <dd>{{ k.slots.teamsOverLimit }}</dd>
                </div>
              </dl>
            </section>

            <section class="panel dash-card">
              <div class="dash-card__head">
                <h3>Conflits rendez-vous / ateliers</h3>
                @if (k.slots.conflicts.length > 0) {
                  <ion-badge color="danger">{{ k.slots.conflicts.length }}</ion-badge>
                }
              </div>
              @if (k.slots.conflicts.length > 0) {
                <ul class="dash-list">
                  @for (c of k.slots.conflicts.slice(0, 6); track c.booking.id + c.workshop.id) {
                    <li>
                      <div>
                        <strong>{{ c.booking.teamName }}</strong> — {{ c.booking.start | frDate }}
                        <div class="muted small">chevauche « {{ c.workshop.title }} »</div>
                      </div>
                    </li>
                  }
                </ul>
                @if (k.slots.conflicts.length > 6) {
                  <p class="viz-empty">et {{ k.slots.conflicts.length - 6 }} de plus</p>
                }
              } @else {
                <p class="viz-empty">Aucun rendez-vous ne chevauche un atelier.</p>
              }
            </section>
          </div>

          <h2 class="dash-section">Assiduité</h2>
          <div class="dash-grid">
            <section class="panel dash-card">
              <div class="dash-card__head"><h3>Bilan des présences</h3></div>
              @if (k.attendance.sheets > 0) {
                <app-split-bar [parts]="attendanceParts()" />
                <div class="section-title">Par formation (seuil {{ pct(e.attendanceAlertThreshold) }})</div>
                <app-meter-list [rows]="attendanceByProgram()" />
              } @else {
                <p class="viz-empty">Aucune feuille de présence saisie.</p>
              }
            </section>

            <section class="panel dash-card dash-span-2">
              <div class="dash-card__head"><h3>Présence par activité</h3></div>
              @if (k.attendance.byActivity.length === 0) {
                <p class="viz-empty">Aucune feuille de présence saisie.</p>
              } @else {
                <div class="table-wrap" tabindex="0" role="region" aria-label="Présence par activité">
                  <table class="data">
                    <thead>
                      <tr>
                        <th>Activité</th>
                        <th>Date</th>
                        <th class="num">Attendus</th>
                        <th class="num">Saisis</th>
                        <th class="num">Taux</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (a of k.attendance.byActivity; track a.id) {
                        <tr>
                          <td>{{ a.title }}</td>
                          <td class="nowrap">{{ a.start | frDate: 'short' }}</td>
                          <td class="num">{{ a.expected }}</td>
                          <td class="num">{{ a.recorded }}</td>
                          <td class="num">
                            <strong>{{ pct(a.rate) }}</strong>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </section>

            <section class="panel dash-card dash-span-all">
              <div class="dash-card__head">
                <h3>Étudiants sous le seuil d’assiduité</h3>
                @if (k.attendance.lowAttendance.length > 12) {
                  <ion-button size="small" fill="clear" routerLink="/app/admin/attendance"
                    >Voir les {{ k.attendance.lowAttendance.length }} étudiants</ion-button
                  >
                } @else {
                  <span>moins de {{ pct(e.attendanceAlertThreshold) }} de présence</span>
                }
              </div>
              @if (k.attendance.lowAttendance.length > 0) {
                <ul class="dash-list dash-list--split">
                  @for (p of k.attendance.lowAttendance.slice(0, 12); track p.email) {
                    <li>
                      <span>{{ p.name }}</span>
                      <span
                        ><b>{{ pct(p.rate) }}</b> sur {{ count(p.sessions, 'séance', 'séances') }}</span
                      >
                    </li>
                  }
                </ul>
              } @else {
                <p class="viz-empty">Aucun étudiant sous le seuil.</p>
              }
            </section>
          </div>

          <h2 class="dash-section">Évaluations et résultats</h2>
          <div class="dash-grid">
            <section class="panel dash-card">
              <div class="dash-card__head"><h3>Évaluations</h3></div>
              <app-bar-list [rows]="evaluationStatusRows()" [share]="true" />
              <div class="section-title">Validées par étape</div>
              <app-meter-list [rows]="stageRows()" />
            </section>

            <section class="panel dash-card">
              <div class="dash-card__head">
                <h3>Évaluateurs</h3>
                <span>validées / affectées</span>
              </div>
              <app-meter-list [rows]="evaluatorRows()" empty="Aucune évaluation affectée." />
              <dl class="dash-facts dash-facts--end">
                <div>
                  <dt>en retard</dt>
                  <dd>{{ k.evaluations.overdue }}</dd>
                </div>
                <div>
                  <dt>équipes sans mini-jury</dt>
                  <dd>{{ k.evaluations.teamsWithoutJury }}</dd>
                </div>
              </dl>
            </section>

            <section class="panel dash-card">
              <div class="dash-card__head"><h3>Notes finales</h3></div>
              @if (k.grades.published === 0) {
                <div class="empty">
                  <ion-icon name="trophy-outline" aria-hidden="true" />
                  <p>Les résultats n’ont pas encore été calculés et publiés.</p>
                  <ion-button size="small" routerLink="/app/admin/results">Calculer les résultats</ion-button>
                </div>
              } @else {
                @if (k.grades.outdated) {
                  <div class="callout callout--warning">
                    <ion-icon name="warning-outline" /> Des évaluations ont changé depuis le dernier calcul ({{
                      k.grades.lastComputedAt | frDate
                    }}).
                  </div>
                }
                @if (k.grades.mean === null) {
                  <p class="viz-empty">
                    {{ count(k.grades.published, 'résultat publié', 'résultats publiés') }}, encore sans note finale :
                    il manque des évaluations validées.
                  </p>
                } @else {
                  <dl class="dash-facts dash-facts--3">
                    <div>
                      <dt>moyenne</dt>
                      <dd>{{ grade(k.grades.mean) }}</dd>
                    </div>
                    <div>
                      <dt>médiane</dt>
                      <dd>{{ grade(k.grades.median) }}</dd>
                    </div>
                    <div>
                      <dt>réussite</dt>
                      <dd>{{ pct(k.grades.passRate) }}</dd>
                    </div>
                    <div>
                      <dt>minimum</dt>
                      <dd>{{ grade(k.grades.min) }}</dd>
                    </div>
                    <div>
                      <dt>maximum</dt>
                      <dd>{{ grade(k.grades.max) }}</dd>
                    </div>
                    <div>
                      <dt>complets sur {{ k.grades.published }}</dt>
                      <dd>{{ k.grades.complete }}</dd>
                    </div>
                  </dl>
                  <div class="section-title">Moyenne par formation</div>
                  <app-bar-list [rows]="gradesByProgram()" format="grade" [max]="e.grading.maxGrade" />
                }
              }
            </section>

            @if (k.grades.mean !== null) {
              <section class="panel dash-card">
                <div class="dash-card__head">
                  <h3>Distribution des notes</h3>
                  <span>étudiants, sur {{ e.grading.maxGrade }}</span>
                </div>
                <app-column-chart [rows]="gradeDistribution()" />
              </section>
            }
            @if (k.grades.teamAverages.length > 0) {
              <section class="panel dash-card dash-span-2">
                <div class="dash-card__head">
                  <h3>Moyenne par équipe</h3>
                  <span>{{ k.grades.teamAverages.length > 10 ? '10 premières' : 'sur ' + e.grading.maxGrade }}</span>
                </div>
                <app-bar-list [rows]="teamAverages()" format="grade" [max]="e.grading.maxGrade" />
              </section>
            }
          </div>
          <p class="muted small">Indicateurs calculés en direct le {{ now() | frDate }}.</p>
        }
      </div>

      <ion-modal
        class="ds-sheet"
        [isOpen]="phaseOpen()"
        [initialBreakpoint]="1"
        [breakpoints]="[0, 1]"
        (didDismiss)="phaseOpen.set(false)"
      >
        <ng-template>
          <div class="ds-sheet__body">
            <h2>Phase de l’édition</h2>
            <p>Les droits des participants suivent la phase : inscriptions, fiches, réservations.</p>
            <div class="ds-choices" role="radiogroup" aria-label="Phase de l’édition">
              @for (p of phaseTrack(); track p.id; let i = $index) {
                <button
                  type="button"
                  role="radio"
                  class="ds-choice"
                  [attr.aria-checked]="phaseChoice() === p.id"
                  (click)="phaseChoice.set(p.id)"
                >
                  <span class="ds-choice__dot" aria-hidden="true"></span>
                  <span class="ds-row__main">
                    <span class="ds-row__title">{{ p.label }}</span>
                    <span class="ds-row__sub"
                      >Étape {{ i + 1 }}{{ p.state === 'current' ? ' · phase actuelle' : '' }}</span
                    >
                  </span>
                </button>
              }
            </div>
            @if (session.edition(); as e) {
              <div class="ds-list ds-block">
                <ion-toggle
                  class="ds-row"
                  [checked]="e.booking.enabled"
                  (ionChange)="toggleBooking($event.detail.checked)"
                  >Réservations des rendez-vous experts</ion-toggle
                >
              </div>
            }
            <ion-button
              class="ds-block"
              expand="block"
              [disabled]="phaseChoice() === session.edition()?.phase"
              (click)="applyPhase()"
              >Changer de phase</ion-button
            >
            <ion-button expand="block" fill="clear" routerLink="/app/admin/settings" (click)="phaseOpen.set(false)"
              >Dates et règles : Paramètres</ion-button
            >
          </div>
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
})
export class DashboardPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly editions = inject(EditionsRepository);
  private readonly exporter = inject(ExportService);
  private readonly ui = inject(UiService);

  protected readonly alertLinks = ALERT_LINKS;
  protected readonly alertIcons = ALERT_ICONS;
  protected readonly alertTags = ALERT_TAGS;
  protected readonly now = clock();

  private readonly roster = live(this.data.roster$);
  private readonly teams = live(this.data.teams$);
  private readonly invitations = live(this.data.invitations$);
  private readonly workshops = live(this.data.workshops$);
  private readonly slots = live(this.data.slots$);
  private readonly bookings = live(this.data.bookings$);
  private readonly attendance = live(this.data.attendance$);
  private readonly evaluations = live(this.data.evaluations$);
  private readonly results = live(this.data.results$);

  protected readonly kpis = computed<DashboardKpis | null>(() => {
    const edition = this.session.edition();
    const parts = {
      roster: this.roster(),
      teams: this.teams(),
      invitations: this.invitations(),
      workshops: this.workshops(),
      slots: this.slots(),
      bookings: this.bookings(),
      attendance: this.attendance(),
      evaluations: this.evaluations(),
      results: this.results(),
    };
    if (!edition || Object.values(parts).some((p) => p === undefined)) return null;
    return computeDashboard({
      edition,
      ...(parts as Required<{ [K in keyof typeof parts]: NonNullable<(typeof parts)[K]> }>),
      now: this.now(),
    });
  });

  // ── Formatting helpers for the template ────────────────────────────────
  protected pct = (v: number | null): string => formatPercent(v);
  /** French decimal comma (17,5 h), not 17.5. */
  protected num = (v: number): string => new Intl.NumberFormat('fr-FR').format(v);
  protected grade = (v: number | null): string => formatGrade(v, this.session.edition()?.grading.decimals ?? 2);
  protected count = (n: number, one: string, many: string): string => `${n} ${n > 1 ? many : one}`;
  protected alertText = alertLabel;

  private programLabel(id: string): string {
    return id === '?' ? 'Non renseignée' : id;
  }

  protected readonly registrationOver = computed(() => {
    const k = this.kpis();
    return !!k && !k.registration.open && k.phase !== 'setup' && k.phase !== 'registration';
  });

  protected readonly criticalAlerts = computed(
    () => this.kpis()?.alerts.filter((a) => a.severity === 'danger').length ?? 0,
  );

  protected readonly phaseTrack = computed(() => {
    const current = EDITION_PHASES.indexOf(this.kpis()?.phase ?? 'setup');
    return EDITION_PHASES.map((id, i) => ({
      id,
      label: PHASE_LABELS[id],
      state: i < current ? 'done' : i === current ? 'current' : 'next',
      step: `Étape ${i + 1} sur ${EDITION_PHASES.length} · ${PHASE_LABELS[id]}`,
    }));
  });

  protected readonly alertHints = ALERT_HINTS;
  private readonly router = inject(Router);

  protected alertLink(code: AlertCode): string {
    return (!this.session.readOnly() && ALERT_ACTIONS[code]) || ALERT_LINKS[code];
  }

  protected readonly phaseStep = computed(() => {
    const phase = this.kpis()?.phase ?? 'setup';
    return `Étape ${EDITION_PHASES.indexOf(phase) + 1} sur ${EDITION_PHASES.length} · ${PHASE_LABELS[phase]}`;
  });

  /** The next date of the edition calendar, with a countdown (« Clôture jeu. 31 déc. · J-5 »). */
  protected readonly deadlineText = computed(() => {
    const e = this.session.edition();
    const now = this.now();
    if (!e) return '';
    const next = DEADLINES.map((d) => ({ ...d, at: e.dates[d.key] }))
      .filter((d): d is typeof d & { at: Date } => !!d.at && d.at.getTime() >= now.getTime())
      .sort((a, b) => a.at.getTime() - b.at.getTime())[0];
    if (!next) return 'Aucune échéance à venir';
    const days = Math.ceil((next.at.getTime() - now.getTime()) / 86_400_000);
    return `${next.label} ${deadlineDay.format(next.at)} · ${days <= 0 ? 'aujourd’hui' : 'J-' + days}`;
  });

  protected readonly tiles = computed<Tile[]>(() => {
    const k = this.kpis();
    if (!k) return [];
    return [
      {
        label: 'Équipes',
        link: '/app/admin/teams',
        value: k.teams.total,
        sub: this.count(k.teams.compliant, 'conforme', 'conformes'),
        ratio: k.teams.complianceRate,
      },
      {
        label: 'Étudiants',
        link: '/app/admin/people',
        value: k.people.students,
        sub: `${this.pct(k.people.activationRate)} de comptes activés`,
        ratio: k.people.activationRate,
      },
      {
        label: 'Rendez-vous',
        link: '/app/admin/slots',
        value: k.slots.booked,
        unit: `/ ${k.slots.total}`,
        sub: this.count(k.slots.upcomingFree, 'créneau libre', 'créneaux libres'),
        ratio: k.slots.bookingRate,
      },
      {
        label: 'Évaluations',
        link: '/app/admin/evaluations',
        value: k.evaluations.validated,
        unit: `/ ${k.evaluations.countable}`,
        sub:
          k.evaluations.countable === 0
            ? 'Aucune affectée'
            : k.evaluations.overdue > 0
              ? `${k.evaluations.overdue} en retard`
              : `${this.pct(k.evaluations.completionRate)} validées`,
        ratio: k.evaluations.completionRate,
      },
    ];
  });

  // ── Phase panel ────────────────────────────────────────────────────────
  protected readonly phaseOpen = signal(false);
  protected readonly phaseChoice = signal<EditionPhase>('setup');

  protected openPhase(): void {
    this.phaseChoice.set(this.session.edition()?.phase ?? 'setup');
    this.phaseOpen.set(true);
  }

  protected async applyPhase(): Promise<void> {
    const phase = this.phaseChoice();
    this.phaseOpen.set(false);
    await this.changePhase(phase);
  }

  protected async openExports(): Promise<void> {
    const choice = await this.ui.menu({
      header: 'Exporter les indicateurs',
      items: [
        { value: 'excel', label: 'Indicateurs en Excel', icon: 'grid-outline' },
        { value: 'pdf', label: 'Indicateurs en PDF', icon: 'document-text-outline' },
        { value: 'all', label: 'Tous les exports', icon: 'download-outline' },
      ],
    });
    if (choice === 'excel') await this.exportExcel();
    else if (choice === 'pdf') await this.exportPdf();
    else if (choice === 'all') await this.router.navigateByUrl('/app/admin/exports');
  }

  // ── Chart rows ─────────────────────────────────────────────────────────
  protected readonly keyRates = computed<MeterRow[]>(() => {
    const k = this.kpis();
    const e = this.session.edition();
    if (!k || !e) return [];
    const over = this.registrationOver();
    const r = (n: number, d: number) => (d > 0 ? n / d : null);
    const withTeam = r(k.people.withTeam, k.people.students);
    return [
      {
        key: 'activation',
        label: 'Comptes activés',
        ratio: k.people.activationRate,
        detail: `${k.people.activated} / ${k.people.students}`,
      },
      {
        key: 'withTeam',
        label: 'Étudiants en équipe',
        ratio: withTeam,
        detail: `${k.people.withTeam} / ${k.people.students}`,
        severity: over && withTeam !== null && withTeam < 1 ? 'critical' : 'normal',
      },
      {
        key: 'compliance',
        label: 'Équipes conformes',
        ratio: k.teams.complianceRate,
        detail: `${k.teams.compliant} / ${k.teams.total}`,
        severity: over && (k.teams.complianceRate ?? 1) < 1 ? 'warning' : 'normal',
      },
      {
        key: 'supervisor',
        label: 'Équipes encadrées',
        ratio: r(k.teams.withSupervisor, k.teams.total),
        detail: `${k.teams.withSupervisor} / ${k.teams.total}`,
      },
      {
        key: 'sheet',
        label: 'Fiches projet complètes',
        ratio: r(k.teams.sheetComplete, k.teams.total),
        detail: `${k.teams.sheetComplete} / ${k.teams.total}`,
      },
      {
        key: 'slots',
        label: 'Créneaux réservés',
        ratio: k.slots.bookingRate,
        detail: `${k.slots.booked} / ${k.slots.total}`,
      },
      {
        key: 'teamsBooking',
        label: 'Équipes avec rendez-vous',
        ratio: r(k.slots.teamsWithBooking, k.teams.total),
        detail: `${k.slots.teamsWithBooking} / ${k.teams.total}`,
      },
      {
        key: 'attendance',
        label: `Présence (seuil ${formatPercent(e.attendanceAlertThreshold)})`,
        ratio: k.attendance.rate,
        severity: k.attendance.rate !== null && k.attendance.rate < e.attendanceAlertThreshold ? 'warning' : 'normal',
        threshold: e.attendanceAlertThreshold,
      },
      {
        key: 'evaluations',
        label: 'Évaluations validées',
        ratio: k.evaluations.completionRate,
        detail: `${k.evaluations.validated} / ${k.evaluations.countable}`,
      },
      { key: 'pass', label: `Taux de réussite (≥ ${e.grading.maxGrade / 2})`, ratio: k.grades.passRate },
    ];
  });

  /** Every programme of the edition, in its configured order, then any unknown one. */
  protected readonly studentsByProgram = computed<PartRow[]>(() => {
    const people = this.kpis()?.people;
    if (!people) return [];
    const order = (this.session.edition()?.programs ?? []).map((p) => p.id);
    const keys = [...new Set([...order.filter((p) => p in people.byProgram), ...Object.keys(people.byProgram)])];
    return keys.map((p) => {
      const total = people.byProgram[p] ?? 0;
      return { key: p, label: this.programLabel(p), total, part: total - (people.withoutTeamByProgram[p] ?? 0) };
    });
  });

  protected readonly slotsByDay = computed<ColumnRow[]>(() =>
    (this.kpis()?.slots.byDay ?? []).map((d) => {
      const free = this.count(d.total - d.booked, 'libre', 'libres');
      return {
        key: String(d.day.getTime()),
        label: shortDay.format(d.day),
        value: d.booked,
        total: d.total,
        tip: `${formatDate(d.day, 'day')} : ${this.count(d.booked, 'réservé', 'réservés')}, ${free}`,
      };
    }),
  );

  protected readonly expertRows = computed<MeterRow[]>(() =>
    (this.kpis()?.slots.byExpert ?? []).map((x) => ({
      key: x.email,
      label: x.name || x.email,
      ratio: x.total ? x.booked / x.total : null,
      detail: `${x.booked} / ${x.total}`,
    })),
  );

  protected readonly evaluatorRows = computed<MeterRow[]>(() =>
    (this.kpis()?.evaluations.evaluatorLoad ?? []).map((x) => ({
      key: x.email,
      label: x.name || x.email,
      ratio: x.total ? x.validated / x.total : null,
      detail: `${x.validated} / ${x.total}`,
    })),
  );

  protected readonly attendanceParts = computed<SplitPart[]>(() => {
    const a = this.kpis()?.attendance;
    return a
      ? [
          { key: 'present', label: 'Présents', value: a.present, tone: 'series' },
          { key: 'late', label: 'Retards', value: a.late, tone: 'warning' },
          { key: 'absent', label: 'Absences', value: a.absent, tone: 'critical' },
          { key: 'excused', label: 'Excusés', value: a.excused, tone: 'neutral' },
        ]
      : [];
  });

  protected readonly teamSizes = computed<BarRow[]>(() =>
    Object.entries(this.kpis()?.teams.sizeDistribution ?? {})
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([size, n]) => ({ key: size, label: `${size} membre${Number(size) > 1 ? 's' : ''}`, value: n })),
  );

  protected readonly compositions = computed<BarRow[]>(() =>
    Object.entries(this.kpis()?.teams.compositionDistribution ?? {}).map(([label, n]) => ({
      key: label,
      label,
      value: n,
    })),
  );

  protected readonly issueRows = computed<BarRow[]>(() => {
    const labels: Record<CompositionIssueCode, string> = {
      too_small: 'Effectif insuffisant',
      too_large: 'Effectif trop élevé',
      program_below_min: 'Formation sous le minimum',
      program_above_max: 'Formation au-delà du maximum',
      program_not_allowed: 'Formation non prévue',
      program_unknown: 'Membre sans formation',
      mixed_isolated: 'Formation isolée mélangée',
    };
    return Object.entries(this.kpis()?.teams.issueCounts ?? {}).map(([code, n]) => ({
      key: code,
      label: labels[code as CompositionIssueCode] ?? compositionIssueLabel({ code: code as CompositionIssueCode }),
      value: n ?? 0,
    }));
  });

  protected readonly depositRows = computed<BarRow[]>(() => {
    const statuses = this.session.edition()?.depositStatuses ?? [];
    const counts = this.kpis()?.teams.depositByStatus ?? {};
    const known = statuses.map((s) => ({ key: s.id, label: s.label, value: counts[s.id] ?? 0 }));
    const unknown = Object.keys(counts)
      .filter((id) => !statuses.some((s) => s.id === id))
      .map((id) => ({ key: id, label: id, value: counts[id] }));
    return [...known, ...unknown];
  });

  protected readonly invitationRows = computed<BarRow[]>(() => {
    const inv = this.kpis()?.invitations;
    return inv
      ? (['pending', 'accepted', 'declined', 'cancelled'] as const).map((s) => ({
          key: s,
          label: INVITATION_STATUS_LABELS[s],
          value: inv[s],
        }))
      : [];
  });

  protected readonly staffRows = computed<BarRow[]>(() => {
    const byRole = this.kpis()?.people.staffByRole;
    return byRole
      ? EDITION_ROLES.filter((r) => r !== 'student').map((r) => ({ key: r, label: ROLE_LABELS[r], value: byRole[r] }))
      : [];
  });

  protected readonly supervisorRows = computed<BarRow[]>(() =>
    (this.kpis()?.supervisorLoad ?? []).map((s) => ({
      key: s.email,
      label: s.name || s.email,
      value: s.teams,
      hint: 'équipes encadrées',
    })),
  );

  protected readonly workshopKinds = computed<BarRow[]>(() =>
    Object.entries(this.kpis()?.workshops.byKind ?? {}).map(([kind, n]) => ({
      key: kind,
      label: WORKSHOP_KIND_LABELS[kind as WorkshopKind] ?? kind,
      value: n,
    })),
  );

  protected readonly bookingsPerTeam = computed<BarRow[]>(() => {
    const d = this.kpis()?.slots.bookingsPerTeam ?? {};
    return ['0', '1', '2', '3+'].filter((k) => k in d).map((k) => ({ key: k, label: `${k} rendez-vous`, value: d[k] }));
  });

  protected readonly attendanceByProgram = computed<MeterRow[]>(() => {
    const e = this.session.edition();
    const by = this.kpis()?.attendance.byProgram ?? {};
    return Object.entries(by).map(([program, rate]) => ({
      key: program,
      label: program,
      ratio: rate,
      threshold: e?.attendanceAlertThreshold,
      severity: e && rate !== null && rate < e.attendanceAlertThreshold ? 'warning' : 'normal',
    }));
  });

  protected readonly evaluationStatusRows = computed<BarRow[]>(() => {
    const s = this.kpis()?.evaluations.byStatus;
    return s ? EVALUATION_STATUSES.map((st) => ({ key: st, label: EVALUATION_STATUS_LABELS[st], value: s[st] })) : [];
  });

  protected readonly stageRows = computed<MeterRow[]>(() => {
    const s = this.kpis()?.evaluations.byStage;
    return s
      ? EVALUATION_STAGES.map((st) => ({
          key: st,
          label: STAGE_LABELS[st],
          ratio: s[st].total ? s[st].validated / s[st].total : null,
          detail: `${s[st].validated} / ${s[st].total}`,
        }))
      : [];
  });

  protected readonly gradeDistribution = computed<ColumnRow[]>(() =>
    (this.kpis()?.grades.distribution ?? []).map((b, i, all) => {
      // French interval notation: [8 ; 12[ excludes 12, the last bucket includes the maximum.
      const label = `[${formatGrade(b.from, 1)} ; ${formatGrade(b.to, 1)}${i === all.length - 1 ? ']' : '['}`;
      return {
        key: String(i),
        label,
        value: b.count,
        tip: `${label} : ${this.count(b.count, 'étudiant', 'étudiants')}`,
      };
    }),
  );

  protected readonly gradesByProgram = computed<BarRow[]>(() =>
    Object.entries(this.kpis()?.grades.byProgram ?? {})
      .filter(([, v]) => v !== null)
      .map(([program, v]) => ({ key: program, label: program, value: v as number })),
  );

  protected readonly teamAverages = computed<BarRow[]>(() =>
    (this.kpis()?.grades.teamAverages ?? [])
      .slice(0, 10)
      .map((t) => ({ key: t.teamId, label: t.teamName, value: t.mean })),
  );

  // ── Edition controls ───────────────────────────────────────────────────

  protected async changePhase(phase: EditionPhase): Promise<void> {
    const e = this.session.edition();
    if (!e || e.phase === phase) return;
    const { id: _id, ...settings } = e;
    const issues = validateEditionSettings({ ...settings, phase });
    if (issues.length > 0) {
      void this.ui.toast(`${issues[0].message} Complétez les paramètres de l’édition.`, 'warning', 5000);
      return;
    }
    const ok = await this.ui.confirm({
      header: `Passer en phase « ${PHASE_LABELS[phase]} » ?`,
      message:
        phase === 'registration'
          ? 'Les étudiants pourront créer et modifier leurs équipes jusqu’à la date limite.'
          : 'Les droits des participants suivent la phase (inscriptions, fiches, réservations).',
    });
    if (ok)
      await this.ui.busy(() => this.editions.patch(e, { phase }, 'edition.phase'), { success: 'Phase mise à jour.' });
  }

  protected async toggleBooking(enabled: boolean): Promise<void> {
    const e = this.session.edition();
    if (!e || e.booking.enabled === enabled) return;
    await this.ui.busy(() => this.editions.patch(e, { booking: { ...e.booking, enabled } }, 'edition.booking'), {
      success: enabled ? 'Réservations ouvertes.' : 'Réservations fermées.',
    });
  }

  // ── Exports ────────────────────────────────────────────────────────────

  private summaryRows(k: DashboardKpis): { Indicateur: string; Valeur: string | number }[] {
    const e = this.session.edition()!;
    return [
      { Indicateur: 'Édition', Valeur: e.name },
      { Indicateur: 'Phase', Valeur: PHASE_LABELS[k.phase] },
      { Indicateur: 'Clôture des inscriptions', Valeur: formatDate(k.registration.deadline) },
      { Indicateur: 'Étudiants', Valeur: k.people.students },
      { Indicateur: 'Comptes activés', Valeur: `${k.people.activated} (${formatPercent(k.people.activationRate)})` },
      { Indicateur: 'Étudiants en équipe', Valeur: k.people.withTeam },
      { Indicateur: 'Étudiants sans équipe', Valeur: k.people.withoutTeam },
      { Indicateur: 'Équipes', Valeur: k.teams.total },
      { Indicateur: 'Équipes conformes', Valeur: `${k.teams.compliant} (${formatPercent(k.teams.complianceRate)})` },
      { Indicateur: 'Équipes incomplètes', Valeur: k.teams.incomplete },
      { Indicateur: 'Taille moyenne', Valeur: k.teams.avgSize ?? '—' },
      { Indicateur: 'Équipes avec encadrant', Valeur: k.teams.withSupervisor },
      { Indicateur: 'Fiches projet complètes', Valeur: k.teams.sheetComplete },
      { Indicateur: 'Équipes créées automatiquement', Valeur: k.teams.autoAssigned },
      { Indicateur: 'Finalistes', Valeur: k.teams.finalists },
      { Indicateur: 'Invitations en attente', Valeur: k.invitations.pending },
      { Indicateur: 'Ateliers (à venir / total)', Valeur: `${k.workshops.upcoming} / ${k.workshops.total}` },
      { Indicateur: 'Heures planifiées', Valeur: k.workshops.hoursPlanned },
      {
        Indicateur: 'Créneaux réservés',
        Valeur: `${k.slots.booked} / ${k.slots.total} (${formatPercent(k.slots.bookingRate)})`,
      },
      { Indicateur: 'Équipes ayant un rendez-vous', Valeur: k.slots.teamsWithBooking },
      { Indicateur: 'Conflits rendez-vous / ateliers', Valeur: k.slots.conflicts.length },
      { Indicateur: 'Taux de présence', Valeur: formatPercent(k.attendance.rate) },
      { Indicateur: 'Étudiants sous le seuil d’assiduité', Valeur: k.attendance.lowAttendance.length },
      {
        Indicateur: 'Évaluations validées',
        Valeur: `${k.evaluations.validated} / ${k.evaluations.countable} (${formatPercent(k.evaluations.completionRate)})`,
      },
      { Indicateur: 'Évaluations en retard', Valeur: k.evaluations.overdue },
      { Indicateur: 'Équipes sans mini-jury', Valeur: k.evaluations.teamsWithoutJury },
      { Indicateur: 'Résultats publiés', Valeur: k.grades.published },
      { Indicateur: 'Moyenne finale', Valeur: formatGrade(k.grades.mean) },
      { Indicateur: 'Médiane', Valeur: formatGrade(k.grades.median) },
      { Indicateur: 'Taux de réussite', Valeur: formatPercent(k.grades.passRate) },
    ];
  }

  private sheets(k: DashboardKpis): SheetSpec[] {
    const bars = (rows: BarRow[], label: string, value = 'Nombre') =>
      rows.map((r) => ({ [label]: r.label, [value]: r.value }));
    return [
      { name: 'Synthèse', rows: this.summaryRows(k) },
      {
        name: 'Alertes',
        rows: k.alerts.map((a) => ({ Niveau: ALERT_TAGS[a.severity], Alerte: alertLabel(a.code, a.count) })),
      },
      {
        name: 'Étudiants par formation',
        rows: this.studentsByProgram().map((r) => ({
          Formation: r.label,
          Étudiants: r.total,
          'En équipe': r.part,
          'Sans équipe': r.total - r.part,
        })),
      },
      { name: 'Taille des équipes', rows: bars(this.teamSizes(), 'Taille') },
      { name: 'Composition', rows: bars(this.compositions(), 'Composition') },
      { name: 'Conformité', rows: bars(this.issueRows(), 'Règle non respectée', 'Équipes') },
      { name: 'Dépôts', rows: bars(this.depositRows(), 'Statut', 'Équipes') },
      {
        name: 'Encadrants',
        rows: k.supervisorLoad.map((s) => ({ Encadrant: s.name, Email: s.email, Équipes: s.teams })),
      },
      { name: 'Invitations', rows: bars(this.invitationRows(), 'Statut') },
      { name: 'Équipe pédagogique', rows: bars(this.staffRows(), 'Rôle') },
      { name: 'Ateliers par type', rows: bars(this.workshopKinds(), 'Type') },
      {
        name: 'Rendez-vous par jour',
        rows: k.slots.byDay.map((d) => ({
          Jour: formatDate(d.day, 'short'),
          Créneaux: d.total,
          Réservés: d.booked,
          Libres: d.total - d.booked,
        })),
      },
      { name: 'Rendez-vous par équipe', rows: bars(this.bookingsPerTeam(), 'Rendez-vous', 'Équipes') },
      {
        name: 'Experts',
        rows: k.slots.byExpert.map((x) => ({ Expert: x.name, Email: x.email, Créneaux: x.total, Réservés: x.booked })),
      },
      {
        name: 'Présence par formation',
        rows: this.attendanceByProgram().map((r) => ({ Formation: r.label, Taux: formatPercent(r.ratio) })),
      },
      {
        name: 'Présence par activité',
        rows: k.attendance.byActivity.map((a) => ({
          Activité: a.title,
          Date: a.start,
          Attendus: a.expected,
          Saisis: a.recorded,
          Taux: formatPercent(a.rate),
        })),
      },
      {
        name: 'Assiduité faible',
        rows: k.attendance.lowAttendance.map((p) => ({
          Étudiant: p.name,
          Email: p.email,
          Taux: formatPercent(p.rate),
          Séances: p.sessions,
        })),
      },
      { name: 'Évaluations par statut', rows: bars(this.evaluationStatusRows(), 'Statut') },
      {
        name: 'Évaluations par étape',
        rows: EVALUATION_STAGES.map((st) => ({
          Étape: STAGE_LABELS[st],
          Affectées: k.evaluations.byStage[st].total,
          Validées: k.evaluations.byStage[st].validated,
        })),
      },
      {
        name: 'Évaluateurs',
        rows: k.evaluations.evaluatorLoad.map((x) => ({
          Évaluateur: x.name,
          Email: x.email,
          Affectées: x.total,
          Validées: x.validated,
        })),
      },
      {
        name: 'Distribution des notes',
        rows:
          k.grades.mean !== null
            ? this.gradeDistribution().map((r) => ({ Intervalle: r.label, Étudiants: r.value }))
            : [],
      },
      { name: 'Notes par formation', rows: bars(this.gradesByProgram(), 'Formation', 'Moyenne') },
      {
        name: 'Moyennes par équipe',
        rows: k.grades.teamAverages.map((t) => ({ Équipe: t.teamName, Moyenne: t.mean })),
      },
    ];
  }

  protected async exportExcel(): Promise<void> {
    const k = this.kpis();
    if (k)
      await this.ui.busy(() => this.exporter.excel(`indicateurs-${stamp()}`, this.sheets(k)), {
        message: 'Export en cours…',
      });
  }

  protected async exportPdf(): Promise<void> {
    const k = this.kpis();
    const e = this.session.edition();
    if (!k || !e) return;
    const toSection = (heading: string, rows: readonly Record<string, unknown>[]) => {
      const head = Object.keys(rows[0] ?? {});
      return { heading, head, body: rows.map((r) => head.map((h) => r[h] as string | number)) };
    };
    const sections = this.sheets(k)
      .filter((s) => s.rows.length > 0)
      .map((s) => toSection(s.name, s.rows));
    await this.ui.busy(
      () => this.exporter.pdf(`indicateurs-${stamp()}`, { title: `Indicateurs — ${e.name}`, sections }),
      { message: 'Export en cours…' },
    );
  }
}
