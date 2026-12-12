import { Component, computed, inject } from '@angular/core';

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
import { computeDashboard, type DashboardKpis } from '../../../domain/kpi';
import {
  EDITION_PHASES,
  EDITION_ROLES,
  EVALUATION_STAGES,
  EVALUATION_STATUSES,
  type EditionPhase,
  type WorkshopKind,
} from '../../../domain/models';
import { clock } from '../../../shared/clock';
import { formatDate, formatGrade, formatPercent } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { VIZ, type BarRow, type MeterRow } from '../../../shared/viz';

const ALERT_ICONS = {
  danger: 'alert-circle-outline',
  warning: 'warning-outline',
  info: 'information-circle-outline',
} as const;
const ALERT_TAGS = { danger: 'Critique', warning: 'À surveiller', info: 'Info' } as const;

@Component({
  selector: 'app-dashboard',
  imports: [...IONIC, ...SHARED_PIPES, ...VIZ, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-menu-button /></ion-buttons>
        <ion-title>Tableau de bord</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="exportExcel()" [disabled]="!kpis()" title="Exporter en Excel"
            ><ion-icon slot="start" name="download-outline" />Excel</ion-button
          >
          <ion-button (click)="exportPdf()" [disabled]="!kpis()" title="Exporter en PDF">PDF</ion-button>
        </ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content class="viz">
      <div class="page stack">
        @if (!kpis()) {
          <ion-progress-bar type="indeterminate" />
          <p class="muted">Chargement des indicateurs…</p>
        } @else {
          @let k = kpis()!;
          @let e = session.edition()!;

          <!-- Edition control -->
          <div class="panel">
            <div class="row row--between">
              <div>
                <h2 class="ion-no-margin">{{ e.name }}</h2>
                <p class="muted small ion-no-margin">
                  @if (k.registration.deadline) {
                    Clôture des inscriptions : {{ k.registration.deadline | frDate }}
                    @if (k.registration.open && k.registration.daysLeft !== null) {
                      ({{ k.registration.daysLeft <= 0 ? 'aujourd’hui' : 'J-' + k.registration.daysLeft }})
                    }
                  } @else {
                    Aucune date limite d’inscription définie.
                  }
                </p>
              </div>
              <div class="filters">
                <ion-select
                  label="Phase"
                  interface="popover"
                  [value]="e.phase"
                  (ionChange)="changePhase($event.detail.value)"
                  [disabled]="session.readOnly()"
                >
                  @for (p of phases; track p) {
                    <ion-select-option [value]="p">{{ phaseLabels[p] }}</ion-select-option>
                  }
                </ion-select>
                <ion-toggle
                  [checked]="e.booking.enabled"
                  (ionChange)="toggleBooking($event.detail.checked)"
                  [disabled]="session.readOnly()"
                  >Réservations</ion-toggle
                >
                <ion-button size="small" fill="outline" routerLink="/app/admin/settings"
                  ><ion-icon slot="start" name="settings-outline" />Paramètres</ion-button
                >
              </div>
            </div>
          </div>

          <!-- Alerts -->
          <div class="panel">
            <h3>Points d’attention</h3>
            @for (a of k.alerts; track a.code) {
              <a class="alert-row" [class]="'alert-row alert-row--' + a.severity" [routerLink]="alertLinks[a.code]">
                <ion-icon [name]="alertIcons[a.severity]" aria-hidden="true" />
                <span>{{ alertText(a.code, a.count) }}</span>
                <span class="alert-row__tag">{{ alertTags[a.severity] }}</span>
                <ion-icon name="chevron-forward-outline" color="medium" />
              </a>
            } @empty {
              <p class="muted small ion-no-margin">
                <ion-icon name="checkmark-circle-outline" /> Aucun point d’attention.
              </p>
            }
          </div>

          <!-- Headline numbers -->
          <div class="viz-tiles">
            <app-stat-tile
              label="Étudiants"
              icon="person-outline"
              [value]="k.people.students"
              [sub]="pct(k.people.activationRate) + ' de comptes activés'"
            />
            <app-stat-tile
              label="Sans équipe"
              icon="person-remove-outline"
              [value]="k.people.withoutTeam"
              [sub]="k.people.withTeam + ' en équipe'"
            />
            <app-stat-tile
              label="Équipes"
              icon="people-outline"
              [value]="k.teams.total"
              [sub]="k.teams.compliant + ' conformes · ' + k.teams.incomplete + ' incomplètes'"
            />
            <app-stat-tile
              label="Ateliers à venir"
              icon="calendar-outline"
              [value]="k.workshops.upcoming"
              [sub]="num(k.workshops.hoursPlanned) + ' h planifiées au total'"
            />
            <app-stat-tile
              label="Rendez-vous"
              icon="time-outline"
              [value]="k.slots.booked"
              [sub]="'sur ' + k.slots.total + ' créneaux · ' + k.slots.upcomingFree + ' libres à venir'"
            />
            <app-stat-tile
              label="Présence"
              icon="checkmark-circle-outline"
              [value]="pct(k.attendance.rate)"
              [sub]="k.attendance.sheets + ' feuille(s) saisie(s)'"
            />
            <app-stat-tile
              label="Évaluations validées"
              icon="clipboard-outline"
              [value]="pct(k.evaluations.completionRate)"
              [sub]="k.evaluations.locked + ' / ' + k.evaluations.total + ' · ' + k.evaluations.overdue + ' en retard'"
            />
            <app-stat-tile
              label="Moyenne finale"
              icon="trophy-outline"
              [value]="grade(k.grades.mean)"
              [sub]="
                k.grades.published
                  ? 'Réussite ' + pct(k.grades.passRate) + ' · ' + k.grades.published + ' résultats'
                  : 'Résultats non publiés'
              "
            />
          </div>

          <div class="grid grid--wide">
            <div class="panel">
              <h3>Taux clés</h3>
              <app-meter-list [rows]="keyRates()" />
            </div>

            <div class="panel">
              <h3>Étudiants par formation</h3>
              <app-bar-list [rows]="studentsByProgram()" />
              <div class="section-title">Sans équipe, par formation</div>
              <app-bar-list [rows]="withoutTeamByProgram()" empty="Tous les étudiants ont une équipe." />
            </div>

            <div class="panel">
              <h3>Composition des équipes</h3>
              <div class="section-title">Taille (membres)</div>
              <app-bar-list [rows]="teamSizes()" empty="Aucune équipe." />
              <div class="section-title">Répartition par formation</div>
              <app-bar-list [rows]="compositions()" [ranked]="true" empty="Aucune équipe." />
            </div>

            <div class="panel">
              <h3>Conformité et suivi des équipes</h3>
              <div class="section-title">Règles non respectées (équipes)</div>
              <app-bar-list [rows]="issueRows()" [ranked]="true" empty="Toutes les équipes respectent les règles." />
              <div class="section-title">Statut du dépôt</div>
              <app-bar-list [rows]="depositRows()" />
              <p class="small muted">
                {{ k.teams.withSupervisor }} avec encadrant · {{ k.teams.sheetComplete }} fiches complètes ·
                {{ k.teams.autoAssigned }} créées automatiquement · {{ k.teams.finalists }} finaliste(s) ·
                {{ k.teams.prizesAwarded }} prix
              </p>
            </div>

            <div class="panel">
              <h3>Invitations</h3>
              <app-bar-list [rows]="invitationRows()" />
              <div class="section-title">Équipe pédagogique (rôles actifs)</div>
              <app-bar-list [rows]="staffRows()" />
            </div>

            <div class="panel">
              <h3>Charge des encadrants</h3>
              @if (k.supervisorLoad.length === 0) {
                <p class="muted small">Aucun encadrant inscrit.</p>
              } @else {
                <app-bar-list [rows]="supervisorRows()" [ranked]="true" />
              }
            </div>

            <div class="panel">
              <h3>Ateliers</h3>
              <p class="small">
                {{ k.workshops.total }} au total · {{ k.workshops.upcoming }} à venir · {{ k.workshops.past }} passés ·
                {{ num(k.workshops.hoursPlanned) }} h
              </p>
              @if (k.workshops.next; as next) {
                <div class="callout callout--info">
                  Prochain : <strong>{{ next.title }}</strong> — {{ next.start | frDate: 'range' : next.end
                  }}{{ next.room ? ' · ' + next.room : '' }}
                </div>
              }
              <div class="section-title">Par type</div>
              <app-bar-list [rows]="workshopKinds()" [ranked]="true" empty="Aucun atelier planifié." />
            </div>

            <div class="panel">
              <h3>Créneaux experts et rendez-vous</h3>
              <p class="small">
                {{ k.slots.teamsWithBooking }} équipe(s) avec au moins un rendez-vous ·
                {{ k.slots.teamsWithoutBooking }} sans · {{ k.slots.teamsOverLimit }} au-delà de la limite
              </p>
              <div class="section-title">Rendez-vous par équipe</div>
              <app-bar-list [rows]="bookingsPerTeam()" empty="Aucune équipe." />
              <div class="section-title">Par expert (réservés / créneaux)</div>
              @for (x of k.slots.byExpert; track x.email) {
                <div class="row row--between small">
                  <span>{{ x.name }}</span><span>{{ x.booked }} / {{ x.total }}</span>
                </div>
              } @empty {
                <p class="muted small">Aucun créneau publié.</p>
              }
              @if (k.slots.conflicts.length > 0) {
                <div class="callout callout--danger">
                  <ion-icon name="alert-circle-outline" /> Conflits rendez-vous / ateliers :
                  <ul>
                    @for (c of k.slots.conflicts.slice(0, 6); track c.booking.id + c.workshop.id) {
                      <li>
                        {{ c.booking.teamName }} — {{ c.booking.start | frDate }} chevauche « {{ c.workshop.title }} »
                      </li>
                    }
                  </ul>
                </div>
              }
            </div>

            <div class="panel">
              <h3>Assiduité</h3>
              <p class="small">
                {{ k.attendance.present }} présents · {{ k.attendance.late }} retards ·
                {{ k.attendance.absent }} absences · {{ k.attendance.excused }} excusés
              </p>
              <div class="section-title">Par formation</div>
              <app-meter-list [rows]="attendanceByProgram()" />
              <div class="section-title">Sous le seuil ({{ pct(e.attendanceAlertThreshold) }})</div>
              @for (p of k.attendance.lowAttendance.slice(0, 8); track p.email) {
                <div class="row row--between small">
                  <span>{{ p.name }}</span><span>{{ pct(p.rate) }} sur {{ p.sessions }} séance(s)</span>
                </div>
              } @empty {
                <p class="muted small">Aucun étudiant sous le seuil.</p>
              }
              @if (k.attendance.lowAttendance.length > 8) {
                <ion-button size="small" fill="clear" routerLink="/app/admin/attendance"
                  >Voir les {{ k.attendance.lowAttendance.length }} étudiants</ion-button
                >
              }
            </div>

            <div class="panel">
              <h3>Présence par activité</h3>
              @if (k.attendance.byActivity.length === 0) {
                <p class="muted small">Aucune feuille de présence saisie.</p>
              } @else {
                <div class="table-wrap">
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
                          <td class="num">{{ pct(a.rate) }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </div>

            <div class="panel">
              <h3>Évaluations</h3>
              <app-bar-list [rows]="evaluationStatusRows()" />
              <div class="section-title">Validées par étape</div>
              <app-meter-list [rows]="stageRows()" />
              <p class="small muted">
                {{ k.evaluations.teamsWithoutJury }} équipe(s) sans mini-jury affecté · {{ k.evaluations.overdue }} en
                retard
              </p>
            </div>

            <div class="panel">
              <h3>Charge des évaluateurs (validées / affectées)</h3>
              @for (x of k.evaluations.evaluatorLoad; track x.email) {
                <div class="row row--between small">
                  <span>{{ x.name || x.email }}</span><span>{{ x.validated }} / {{ x.total }}</span>
                </div>
              } @empty {
                <p class="muted small">Aucune évaluation affectée.</p>
              }
            </div>

            <div class="panel">
              <h3>Notes finales</h3>
              @if (k.grades.published === 0) {
                <p class="muted small">Les résultats n’ont pas encore été calculés et publiés.</p>
                <ion-button size="small" routerLink="/app/admin/results">Calculer les résultats</ion-button>
              } @else {
                <p class="small">
                  Moyenne {{ grade(k.grades.mean) }} · médiane {{ grade(k.grades.median) }} · min
                  {{ grade(k.grades.min) }} · max {{ grade(k.grades.max) }} · {{ k.grades.complete }} complets /
                  {{ k.grades.incomplete }} incomplets
                </p>
                @if (k.grades.outdated) {
                  <div class="callout callout--warning">
                    <ion-icon name="warning-outline" /> Des évaluations ont changé depuis le dernier calcul ({{
                      k.grades.lastComputedAt | frDate
                    }}).
                  </div>
                }
                <div class="section-title">Distribution (sur {{ e.grading.maxGrade }})</div>
                <app-bar-list [rows]="gradeDistribution()" />
                <div class="section-title">Moyenne par formation</div>
                <app-bar-list [rows]="gradesByProgram()" format="grade" [max]="e.grading.maxGrade" />
              }
            </div>

            @if (k.grades.teamAverages.length > 0) {
              <div class="panel">
                <h3>Moyenne par équipe (10 premières)</h3>
                <app-bar-list [rows]="teamAverages()" format="grade" [max]="e.grading.maxGrade" />
              </div>
            }
          </div>
          <p class="muted small">Indicateurs calculés en direct le {{ now() | frDate }}.</p>
        }
      </div>
    </ion-content>
  `,
})
export class DashboardPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly editions = inject(EditionsRepository);
  private readonly exporter = inject(ExportService);
  private readonly ui = inject(UiService);

  protected readonly phases = EDITION_PHASES;
  protected readonly phaseLabels = PHASE_LABELS;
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
  protected alertText = alertLabel;

  private programLabel(id: string): string {
    return id === '?' ? 'Non renseignée' : id;
  }

  private registrationOver = computed(() => {
    const k = this.kpis();
    return !!k && !k.registration.open && k.phase !== 'setup' && k.phase !== 'registration';
  });

  // ── Chart rows (one series each) ───────────────────────────────────────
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
        label: 'Équipes ayant rencontré un expert',
        ratio: r(k.slots.teamsWithBooking, k.teams.total),
        detail: `${k.slots.teamsWithBooking} / ${k.teams.total}`,
      },
      {
        key: 'attendance',
        label: 'Présence aux activités',
        ratio: k.attendance.rate,
        severity: k.attendance.rate !== null && k.attendance.rate < e.attendanceAlertThreshold ? 'warning' : 'normal',
      },
      {
        key: 'evaluations',
        label: 'Évaluations validées',
        ratio: k.evaluations.completionRate,
        detail: `${k.evaluations.locked} / ${k.evaluations.total}`,
      },
      { key: 'pass', label: `Taux de réussite (≥ ${e.grading.maxGrade / 2})`, ratio: k.grades.passRate },
    ];
  });

  private programRows(counts: Record<string, number>): BarRow[] {
    const order = (this.session.edition()?.programs ?? []).map((p) => p.id);
    const keys = [...new Set([...order.filter((p) => p in counts), ...Object.keys(counts)])];
    return keys.map((p) => ({ key: p, label: this.programLabel(p), value: counts[p] ?? 0 }));
  }

  protected readonly studentsByProgram = computed(() => this.programRows(this.kpis()?.people.byProgram ?? {}));
  protected readonly withoutTeamByProgram = computed(() =>
    this.programRows(this.kpis()?.people.withoutTeamByProgram ?? {}),
  );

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

  protected readonly gradeDistribution = computed<BarRow[]>(() =>
    (this.kpis()?.grades.distribution ?? []).map((b, i, all) => ({
      key: String(i),
      // French interval notation: [8 ; 12[ excludes 12, the last bucket includes the maximum.
      label: `[${formatGrade(b.from, 1)} ; ${formatGrade(b.to, 1)}${i === all.length - 1 ? ']' : '['}`,
      value: b.count,
    })),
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
        Valeur: `${k.evaluations.locked} / ${k.evaluations.total} (${formatPercent(k.evaluations.completionRate)})`,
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
      { name: 'Étudiants par formation', rows: bars(this.studentsByProgram(), 'Formation') },
      { name: 'Taille des équipes', rows: bars(this.teamSizes(), 'Taille') },
      { name: 'Composition', rows: bars(this.compositions(), 'Composition') },
      { name: 'Conformité', rows: bars(this.issueRows(), 'Règle non respectée', 'Équipes') },
      { name: 'Dépôts', rows: bars(this.depositRows(), 'Statut', 'Équipes') },
      {
        name: 'Encadrants',
        rows: k.supervisorLoad.map((s) => ({ Encadrant: s.name, Email: s.email, Équipes: s.teams })),
      },
      {
        name: 'Experts',
        rows: k.slots.byExpert.map((x) => ({ Expert: x.name, Email: x.email, Créneaux: x.total, Réservés: x.booked })),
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
      {
        name: 'Évaluateurs',
        rows: k.evaluations.evaluatorLoad.map((x) => ({
          Évaluateur: x.name,
          Email: x.email,
          Affectées: x.total,
          Validées: x.validated,
        })),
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
      () => this.exporter.pdf(`indicateurs-${stamp()}`, { title: `Tableau de bord — ${e.name}`, sections }),
      { message: 'Export en cours…' },
    );
  }
}
