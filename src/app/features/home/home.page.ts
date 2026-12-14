import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';

import { AgendaService } from '../../core/data/agenda.service';
import { EditionData, liveWhen } from '../../core/data/edition-data.service';
import { SessionService } from '../../core/session/session.service';
import { InstallService } from '../../core/ui/install.service';
import { checkComposition } from '../../domain/composition';
import { clock } from '../../shared/clock';
import { relativeDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

const KIND_COLORS = { workshop: 'primary', booking: 'secondary', evaluation: 'tertiary' } as const;

const STAFF_LINKS = [
  {
    link: '/app/admin/dashboard',
    icon: 'speedometer-outline',
    title: 'Tableau de bord',
    text: 'Indicateurs et points d’attention',
  },
  { link: '/app/admin/teams', icon: 'people-outline', title: 'Équipes', text: 'Composition, encadrants, dépôts' },
  {
    link: '/app/admin/evaluations',
    icon: 'clipboard-outline',
    title: 'Évaluations',
    text: 'Affectations et avancement',
  },
  { link: '/app/admin/settings', icon: 'settings-outline', title: 'Paramètres', text: 'Dates, règles, barème' },
] as const;

@Component({
  selector: 'app-home',
  imports: [...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-menu-button /></ion-buttons>
        <ion-title>Accueil</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page stack">
        <section class="hero">
          <div class="hero__intro">
            <h2>Bonjour {{ session.me()?.firstName || session.displayName() }}</h2>
            @if (session.edition(); as edition) {
              <p>{{ edition.name }} · {{ edition.phase | label: 'phase' }}</p>
            }
          </div>
          @if (next()[0]; as first) {
            <a class="hero__next" [routerLink]="first.link">
              <app-date-tile [date]="first.start" />
              <span>
                <small>{{ first.start.getTime() <= now().getTime() ? 'En ce moment' : 'Prochaine activité' }}</small>
                <strong>{{ first.title }}</strong>
                <small>{{ when(first.start) }}{{ first.location ? ' · ' + first.location : '' }}</small>
              </span>
            </a>
          }
        </section>

        @if (registrationBanner(); as reg) {
          <div class="callout ion-no-margin" [class.callout--warning]="reg.urgent" [class.callout--info]="!reg.urgent">
            <strong>Inscriptions ouvertes</strong> jusqu’au {{ reg.deadline | frDate }}
            @if (reg.daysLeft !== null) {
              ({{ reg.daysLeft <= 0 ? 'dernier jour' : 'J-' + reg.daysLeft }})
            }
          </div>
        }

        @if (install.suggested()) {
          <div class="install-card">
            <ion-icon class="row-icon" name="phone-portrait-outline" aria-hidden="true" />
            <span>
              <strong>Installez l’application</strong>
              <small>Une icône sur votre écran d’accueil, et les notifications du Challenge.</small>
            </span>
            <ion-button size="small" (click)="installApp()">Installer</ion-button>
            <ion-button
              class="icon-btn"
              fill="clear"
              color="medium"
              (click)="install.hideSuggestion()"
              title="Ne plus afficher"
              aria-label="Ne plus afficher cette suggestion"
              ><ion-icon slot="icon-only" name="close"
            /></ion-button>
          </div>
        }

        <div class="home">
          <div class="home__cards">
            @if (isStudent()) {
              <a class="link-card" routerLink="/app/team">
                <ion-icon class="row-icon" name="people-outline" aria-hidden="true" />
                @if (myTeam() === undefined) {
                  <ion-skeleton-text animated style="width: 60%" />
                } @else if (myTeam(); as team) {
                  <span>
                    <span class="link-card__title"
                      >{{ team.name }}
                      <ion-badge [color]="teamCompliant() ? 'success' : 'warning'">{{
                        teamCompliant() ? 'Conforme' : 'À compléter'
                      }}</ion-badge></span
                    >
                    <small>{{ team.memberEmails.length | counted: 'membre' }}</small>
                    <small>Encadrant : {{ team.supervisorName || 'non affecté' }}</small>
                    <small>Fiche projet {{ sheetComplete() ? 'complète' : 'à compléter' }}</small>
                  </span>
                } @else {
                  <span>
                    <span class="link-card__title">Mon équipe</span>
                    <small>Vous n’avez pas encore d’équipe.</small>
                    @if (pendingInvitations() > 0) {
                      <ion-badge color="primary">{{
                        pendingInvitations() | counted: 'invitation en attente' : 'invitations en attente'
                      }}</ion-badge>
                    }
                  </span>
                }
                <ion-icon name="chevron-forward-outline" aria-hidden="true" />
              </a>
              <a class="link-card" routerLink="/app/slots">
                <ion-icon class="row-icon" name="time-outline" aria-hidden="true" />
                <span>
                  <span class="link-card__title">Rendez-vous experts</span>
                  <small>Réserver un créneau avec un expert TSP</small>
                </span>
                <ion-icon name="chevron-forward-outline" aria-hidden="true" />
              </a>
            }

            @if (isEvaluator()) {
              <a class="link-card" routerLink="/app/evaluations">
                <ion-icon class="row-icon" name="clipboard-outline" aria-hidden="true" />
                <span>
                  <span class="link-card__title">Mes évaluations</span>
                  <small>{{ evaluationsTodo() }} à réaliser · {{ evaluationsDone() | counted: 'validée' }}</small>
                </span>
                <ion-icon name="chevron-forward-outline" aria-hidden="true" />
              </a>
            }

            @if (isSupervisor()) {
              <a class="link-card" routerLink="/app/supervision">
                <ion-icon class="row-icon" name="school-outline" aria-hidden="true" />
                <span>
                  <span class="link-card__title">Encadrement</span>
                  <small>{{ supervised()?.length ?? 0 | counted: 'équipe encadrée' : 'équipes encadrées' }}</small>
                </span>
                <ion-icon name="chevron-forward-outline" aria-hidden="true" />
              </a>
            }

            @if (isExpert()) {
              <a class="link-card" routerLink="/app/slots">
                <ion-icon class="row-icon" name="time-outline" aria-hidden="true" />
                <span>
                  <span class="link-card__title">Mes créneaux</span>
                  <small>{{ upcomingExpertBookings() }} rendez-vous à venir</small>
                </span>
                <ion-icon name="chevron-forward-outline" aria-hidden="true" />
              </a>
            }

            @if (session.isStaff()) {
              @for (l of staffLinks; track l.link) {
                <a class="link-card" [routerLink]="l.link">
                  <ion-icon class="row-icon" [name]="l.icon" aria-hidden="true" />
                  <span>
                    <span class="link-card__title">{{ l.title }}</span>
                    <small>{{ l.text }}</small>
                  </span>
                  <ion-icon name="chevron-forward-outline" aria-hidden="true" />
                </a>
              }
            }
          </div>

          <section class="home__agenda">
            <div class="day-head ion-no-margin">
              <div class="section-title">Prochaines activités</div>
              <ion-button fill="clear" size="small" routerLink="/app/calendar">Tout le calendrier</ion-button>
            </div>
            @if (agenda.loading()) {
              <ion-skeleton-text animated style="height: 60px" />
            } @else if (next().length === 0) {
              <div class="empty">
                <ion-icon name="calendar-outline" />
                Aucune activité prévue pour le moment.
              </div>
            } @else {
              <ion-list lines="full" class="panel ion-no-padding">
                @for (item of next(); track item.key) {
                  <ion-item [routerLink]="item.link" [detail]="false">
                    <app-date-tile slot="start" [date]="item.start" />
                    <div class="item-flex">
                      <ion-label class="ion-text-wrap">
                        <h3>{{ item.title }}</h3>
                        <p>
                          {{ item.start | frDate: 'time' }} – {{ item.end | frDate: 'time'
                          }}{{ item.location ? ' · ' + item.location : '' }}
                        </p>
                        @if (item.kind === 'booking') {
                          <p>{{ item.subtitle }}</p>
                        }
                      </ion-label>
                      <div class="item-flex__side">
                        <ion-badge [color]="kindColors[item.kind]">{{
                          item.kind === 'booking' ? 'Rendez-vous' : item.subtitle
                        }}</ion-badge>
                      </div>
                    </div>
                  </ion-item>
                }
              </ion-list>
            }
          </section>
        </div>
      </div>
    </ion-content>
  `,
})
export class HomePage {
  protected readonly session = inject(SessionService);
  protected readonly agenda = inject(AgendaService);
  protected readonly install = inject(InstallService);
  private readonly router = inject(Router);
  private readonly data = inject(EditionData);
  protected readonly kindColors = KIND_COLORS;
  protected readonly staffLinks = STAFF_LINKS;
  protected readonly now = clock();

  protected readonly isStudent = computed(() => this.session.hasRole('student'));
  protected readonly isEvaluator = computed(() => this.session.hasRole('evaluator'));
  protected readonly isSupervisor = computed(() => this.session.hasRole('supervisor'));
  protected readonly isExpert = computed(() => this.session.hasRole('expert'));

  protected readonly myTeam = liveWhen(this.isStudent, this.data.myTeam$, null);
  private readonly invitations = liveWhen(this.isStudent, this.data.myInvitations$, []);
  private readonly evaluations = liveWhen(this.isEvaluator, this.data.myEvaluations$, []);
  protected readonly supervised = liveWhen(this.isSupervisor, this.data.supervisedTeams$, []);
  private readonly expertBookings = liveWhen(this.isExpert, this.data.expertBookings$, []);

  protected readonly next = computed(() => this.agenda.upcoming().slice(0, 5));

  /** One tap where the browser allows it, the written steps elsewhere (iPhone). */
  protected async installApp(): Promise<void> {
    if (this.install.canPrompt()) await this.install.prompt();
    else await this.router.navigateByUrl('/installer');
  }

  /** « demain à 14:00 », « lundi 14 décembre à 09:00 » */
  protected when(date: Date): string {
    return relativeDay(date, this.now());
  }

  protected readonly registrationBanner = computed(() => {
    const e = this.session.edition();
    if (!e || !this.session.registrationOpen() || !this.isStudent()) return null;
    const deadline = e.dates.registrationDeadline;
    const daysLeft = deadline ? Math.ceil((deadline.getTime() - Date.now()) / 86_400_000) : null;
    return { deadline, daysLeft, urgent: daysLeft !== null && daysLeft <= 3 };
  });

  protected readonly teamCompliant = computed(() => {
    const team = this.myTeam();
    const e = this.session.edition();
    return !!team && !!e && checkComposition(Object.values(team.members), e.teamRules).compliant;
  });

  protected readonly sheetComplete = computed(() => {
    const s = this.myTeam()?.sheet;
    return !!(s?.title && s.need && s.solution && s.moodleUrl);
  });

  protected readonly pendingInvitations = computed(
    () => (this.invitations() ?? []).filter((i) => i.status === 'pending').length,
  );
  protected readonly evaluationsTodo = computed(
    () => (this.evaluations() ?? []).filter((e) => !e.locked && e.status !== 'evaluator_absent').length,
  );
  protected readonly evaluationsDone = computed(() => (this.evaluations() ?? []).filter((e) => e.locked).length);
  protected readonly upcomingExpertBookings = computed(
    () => (this.expertBookings() ?? []).filter((b) => b.end.getTime() > Date.now()).length,
  );
}
