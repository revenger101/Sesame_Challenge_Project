import { Component, computed, inject } from '@angular/core';

import { AgendaService } from '../../core/data/agenda.service';
import { EditionData, liveWhen } from '../../core/data/edition-data.service';
import { compositionIssueLabel } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { checkComposition } from '../../domain/composition';
import type { Invitation } from '../../domain/models';
import { clock } from '../../shared/clock';
import { MeButtonComponent, TypeLabelComponent } from '../../shared/ds';
import { countdown, daysBetween, formatDate, lowerDay, shortDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';
import { InvitationActions } from '../student/invitation-actions';

interface Step {
  key: string;
  title: string;
  sub?: string;
  done: boolean;
  /** Greyed while an earlier step is missing (no team yet). */
  locked: boolean;
  action?: { label: string; link: string; tab?: string };
}

interface RoleLink {
  link: string;
  icon: string;
  title: string;
  text: string;
}

/** Length of the progress ring (2π × 18). */
const RING = 113.1;

@Component({
  selector: 'app-home',
  imports: [MeButtonComponent, TypeLabelComponent, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header class="ds-header-hero">
      <ion-toolbar>
        <ion-title>Accueil</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        <section class="ds-welcome">
          <h2>Bonjour {{ session.me()?.firstName || session.displayName() }}</h2>
          @if (registration(); as reg) {
            <p>
              <span class="ds-welcome__live" [class.ds-welcome__live--urgent]="reg.urgent" aria-hidden="true"></span>
              Inscriptions ouvertes · {{ reg.text }}
            </p>
          } @else if (session.edition(); as edition) {
            <p>
              <span class="ds-welcome__live" aria-hidden="true"></span>
              {{ edition.name }} · {{ edition.phase | label: 'phase' }}
            </p>
          }
        </section>

        @if (isStudent()) {
          <section class="ds-card ds-lift" aria-labelledby="steps-title">
            <div class="ds-steps__head">
              <div>
                <h3 id="steps-title">Vos prochaines étapes</h3>
                <p>{{ doneCount() }} sur {{ steps().length }} faites</p>
              </div>
              <svg class="ds-ring" viewBox="0 0 44 44" aria-hidden="true">
                <circle class="ds-ring__track" cx="22" cy="22" r="18" />
                @if (doneCount() > 0) {
                  <circle
                    class="ds-ring__value"
                    cx="22"
                    cy="22"
                    r="18"
                    transform="rotate(-90 22 22)"
                    [attr.stroke-dasharray]="ringDash()"
                  />
                }
              </svg>
            </div>
            @if (myTeam() === undefined) {
              <ion-skeleton-text animated style="height: 120px; margin: 8px 16px 16px; width: auto" />
            } @else {
              <ol class="ds-steps__list">
                @for (step of steps(); track step.key) {
                  <li class="ds-step" [class.ds-step--done]="step.done" [class.ds-step--locked]="step.locked">
                    <span class="ds-step__check">
                      @if (step.done) {
                        <ion-icon name="checkmark" aria-hidden="true" />
                      }
                    </span>
                    <div class="ds-step__main">
                      <span class="ds-step__title"
                        >{{ step.title }}<span class="sr-only">{{ step.done ? ' : fait' : ' : à faire' }}</span></span
                      >
                      @if (step.sub) {
                        <span class="ds-step__sub">{{ step.sub }}</span>
                      }
                      @if (step.key === 'team' && !step.done) {
                        @for (inv of pendingInvitations(); track inv.id) {
                          <div class="ds-invite">
                            <div class="ds-invite__who">
                              <app-avatar [team]="true" [name]="inv.teamName" />
                              <div class="ds-row__main">
                                <span class="ds-row__title">{{ inv.teamName }} vous invite</span>
                                <span class="ds-row__sub">Par {{ inv.fromName }}</span>
                              </div>
                            </div>
                            @if (session.registrationOpen()) {
                              <div class="ds-actions">
                                <ion-button
                                  fill="outline"
                                  color="medium"
                                  size="small"
                                  (click)="invitations.decline(inv)"
                                  >Refuser</ion-button
                                >
                                <ion-button size="small" (click)="accept(inv)">Accepter</ion-button>
                              </div>
                            }
                          </div>
                        }
                        @if (pendingInvitations().length > 0 && session.registrationOpen()) {
                          <a class="ds-step__link" routerLink="/app/team">ou créer votre équipe</a>
                        }
                      }
                    </div>
                    @if (step.action; as a) {
                      <ion-button size="small" [routerLink]="a.link" [queryParams]="a.tab ? { tab: a.tab } : null">{{
                        a.label
                      }}</ion-button>
                    }
                  </li>
                }
              </ol>
            }
          </section>
        } @else if (roleLinks().length > 0) {
          <ul class="ds-list ds-lift">
            @for (l of roleLinks(); track l.link) {
              <li>
                <a class="ds-row" [routerLink]="l.link">
                  <span class="ds-row__icon"><ion-icon [name]="l.icon" aria-hidden="true" /></span>
                  <span class="ds-row__main">
                    <span class="ds-row__title">{{ l.title }}</span>
                    <span class="ds-row__sub">{{ l.text }}</span>
                  </span>
                  <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
                </a>
              </li>
            }
          </ul>
        }

        <h2 class="ds-sec">Prochaine activité</h2>
        @if (agenda.loading()) {
          <ion-skeleton-text animated style="height: 76px; border-radius: 18px" />
        } @else if (next()[0]; as first) {
          <div class="ds-card">
            <a class="ds-ev ds-ev--lead" [attr.data-type]="first.type" [routerLink]="first.link">
              <span class="ds-ev__bar" aria-hidden="true"></span>
              <span class="ds-ev__main">
                <span class="ds-row__title">{{ first.title }}</span>
                <span class="ds-row__sub"
                  >{{ day(first.start) }} · {{ first.start | frDate: 'time' }} – {{ first.end | frDate: 'time' }}</span
                >
                @if (first.location) {
                  <span class="ds-row__sub">{{ first.location }}</span>
                }
                <app-type [type]="first.type" [label]="first.kind === 'booking' ? 'Rendez-vous' : first.subtitle" />
              </span>
              @if (soon(first); as badge) {
                <span class="ds-ev__end ds-badge ds-badge--info">{{ badge }}</span>
              }
            </a>
          </div>
        } @else {
          <div class="ds-card ds-empty">
            <p>Aucune activité prévue pour le moment.</p>
          </div>
        }

        @if (later().length > 0) {
          <h2 class="ds-sec">Ensuite <a routerLink="/app/calendar">Agenda</a></h2>
          <ul class="ds-list">
            @for (item of later(); track item.key) {
              <li>
                <a class="ds-ev" [attr.data-type]="item.type" [routerLink]="item.link">
                  <span class="ds-ev__bar" aria-hidden="true"></span>
                  <span class="ds-ev__time"
                    >{{ item.start | frDate: 'time' }}<small>{{ shortDay(item.start) }}</small></span
                  >
                  <span class="ds-ev__main">
                    <span class="ds-row__title">{{ item.title }}</span>
                    <span class="ds-row__sub">{{
                      item.kind === 'booking' ? item.subtitle : item.location || item.subtitle
                    }}</span>
                    <app-type [type]="item.type" [label]="item.kind === 'booking' ? 'Rendez-vous' : item.subtitle" />
                  </span>
                </a>
              </li>
            }
          </ul>
        }
      </div>
    </ion-content>
  `,
})
export class HomePage {
  protected readonly session = inject(SessionService);
  protected readonly agenda = inject(AgendaService);
  protected readonly invitations = inject(InvitationActions);
  private readonly data = inject(EditionData);
  protected readonly now = clock();
  protected readonly shortDay = shortDay;

  protected readonly isStudent = computed(() => this.session.hasRole('student'));
  protected readonly isEvaluator = computed(() => this.session.hasRole('evaluator'));
  protected readonly isSupervisor = computed(() => this.session.hasRole('supervisor'));
  protected readonly isExpert = computed(() => this.session.hasRole('expert'));

  protected readonly myTeam = liveWhen(this.isStudent, this.data.myTeam$, null);
  private readonly received = liveWhen(this.isStudent, this.data.myInvitations$, []);
  private readonly teamBookings = liveWhen(this.isStudent, this.data.myTeamBookings$, []);
  private readonly slots = liveWhen(this.isStudent, this.data.slots$, []);
  private readonly evaluations = liveWhen(this.isEvaluator, this.data.myEvaluations$, []);
  protected readonly supervised = liveWhen(this.isSupervisor, this.data.supervisedTeams$, []);
  private readonly expertBookings = liveWhen(this.isExpert, this.data.expertBookings$, []);

  protected readonly next = computed(() => this.agenda.upcoming().slice(0, 5));
  protected readonly later = computed(() => this.next().slice(1));

  protected day(date: Date): string {
    return formatDate(date, 'day');
  }

  protected soon(item: { start: Date; end: Date }): string | null {
    return countdown(item.start, item.end, this.now());
  }

  protected readonly registration = computed(() => {
    const e = this.session.edition();
    if (!e || !this.session.registrationOpen() || !this.isStudent()) return null;
    const deadline = e.dates.registrationDeadline;
    if (!deadline) return { text: 'pas de date de clôture', urgent: false };
    const days = daysBetween(deadline, this.now());
    const text = days <= 0 ? 'clôture aujourd’hui' : days === 1 ? 'clôture demain' : `clôture dans ${days} jours`;
    return { text, urgent: days <= 3 };
  });

  protected readonly pendingInvitations = computed(() => (this.received() ?? []).filter((i) => i.status === 'pending'));

  protected accept(inv: Invitation): Promise<void> {
    return this.invitations.accept(inv, this.pendingInvitations());
  }

  /** The student's checklist; it follows the order of the Challenge. */
  protected readonly steps = computed<Step[]>(() => {
    const team = this.myTeam();
    const edition = this.session.edition();
    const open = this.session.registrationOpen();
    const deadline = edition?.dates.registrationDeadline ?? null;
    const noTeam = !team;

    const report = team && edition ? checkComposition(Object.values(team.members), edition.teamRules) : null;
    const sheet = team?.sheet;
    const sheetDone = !!(sheet?.title && sheet.need && sheet.solution && sheet.moodleUrl);
    const sheetDeadline = edition?.dates.sheetDeadline ?? deadline;

    const now = this.now().getTime();
    const bookings = this.teamBookings() ?? [];
    const nextBooking = bookings
      .filter((b) => b.end.getTime() > now)
      .sort((a, b) => a.start.getTime() - b.start.getTime())[0];
    const bookingOpen = !!edition?.booking.enabled;
    const free = (this.slots() ?? []).filter((s) => !s.booked && s.start.getTime() > now).length;

    return [
      {
        key: 'team',
        title: team ? `Rejoindre une équipe · ${team.name}` : 'Rejoindre une équipe',
        sub: team
          ? undefined
          : !open
            ? 'Les inscriptions sont closes : la coordination vous affectera à une équipe.'
            : this.pendingInvitations().length > 0
              ? undefined
              : deadline
                ? `Créez la vôtre ou attendez une invitation, avant le ${lowerDay(deadline)}.`
                : 'Créez la vôtre ou attendez une invitation.',
        done: !!team,
        locked: false,
        action:
          !team && open && this.pendingInvitations().length === 0 ? { label: 'Créer', link: '/app/team' } : undefined,
      },
      {
        key: 'composition',
        title: 'Composition conforme',
        sub: report && !report.compliant && report.issues[0] ? compositionIssueLabel(report.issues[0]) : undefined,
        done: !!report?.compliant,
        locked: noTeam,
        action: report && !report.compliant ? { label: 'Voir', link: '/app/team' } : undefined,
      },
      {
        key: 'sheet',
        title: 'Fiche projet complète',
        sub:
          team && !sheetDone && sheetDeadline && this.session.sheetEditable()
            ? `À compléter avant le ${lowerDay(sheetDeadline)}.`
            : undefined,
        done: sheetDone,
        locked: noTeam,
        action:
          team && !sheetDone && this.session.sheetEditable()
            ? { label: 'Compléter', link: '/app/team', tab: 'sheet' }
            : undefined,
      },
      {
        key: 'booking',
        title: bookings.length > 0 ? 'Rendez-vous expert réservé' : 'Réserver un rendez-vous expert',
        sub: nextBooking
          ? `${formatDate(nextBooking.start, 'day')} à ${formatDate(nextBooking.start, 'time')}`
          : team && bookings.length === 0
            ? bookingOpen
              ? free > 0
                ? `${free} créneau${free > 1 ? 'x' : ''} libre${free > 1 ? 's' : ''}`
                : 'Aucun créneau libre pour le moment.'
              : 'Les réservations ne sont pas encore ouvertes.'
            : undefined,
        done: bookings.length > 0,
        locked: noTeam,
        action: !team
          ? undefined
          : bookings.length > 0
            ? { label: 'Voir', link: '/app/slots' }
            : bookingOpen && free > 0
              ? { label: 'Réserver', link: '/app/slots' }
              : undefined,
      },
    ];
  });

  protected readonly doneCount = computed(() => this.steps().filter((s) => s.done).length);
  protected readonly ringDash = computed(
    () => `${((this.doneCount() / this.steps().length) * RING).toFixed(1)} ${RING}`,
  );

  /** Entry points of the other roles (their own screens come in the next phase). */
  protected readonly roleLinks = computed<RoleLink[]>(() => {
    const links: RoleLink[] = [];
    if (this.isEvaluator()) {
      const evals = this.evaluations() ?? [];
      const todo = evals.filter((e) => !e.locked && e.status !== 'evaluator_absent').length;
      const done = evals.filter((e) => e.locked).length;
      links.push({
        link: '/app/evaluations',
        icon: 'clipboard-outline',
        title: 'Mes évaluations',
        text: `${todo} à réaliser · ${done} validée${done > 1 ? 's' : ''}`,
      });
    }
    if (this.isSupervisor()) {
      const n = this.supervised()?.length ?? 0;
      links.push({
        link: '/app/supervision',
        icon: 'school-outline',
        title: 'Encadrement',
        text: n === 0 ? 'Aucune équipe encadrée' : `${n} équipe${n > 1 ? 's' : ''} encadrée${n > 1 ? 's' : ''}`,
      });
    }
    if (this.isExpert()) {
      const n = (this.expertBookings() ?? []).filter((b) => b.end.getTime() > this.now().getTime()).length;
      links.push({
        link: '/app/slots',
        icon: 'time-outline',
        title: 'Mes créneaux',
        text: `${n} rendez-vous à venir`,
      });
    }
    if (this.session.isStaff()) {
      links.push(
        {
          link: '/app/admin/dashboard',
          icon: 'stats-chart-outline',
          title: 'Pilotage',
          text: 'Indicateurs et points d’attention',
        },
        { link: '/app/admin/teams', icon: 'people-outline', title: 'Équipes', text: 'Composition, encadrants, dépôts' },
      );
    }
    return links;
  });
}
