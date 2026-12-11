import { Component, computed, inject } from '@angular/core';

import { AgendaService } from '../../core/data/agenda.service';
import { EditionData, liveWhen } from '../../core/data/edition-data.service';
import { SessionService } from '../../core/session/session.service';
import { checkComposition } from '../../domain/composition';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';

const AGENDA_ICONS = {
  workshop: 'calendar-outline',
  booking: 'time-outline',
  evaluation: 'clipboard-outline',
} as const;

@Component({
  selector: 'app-home',
  imports: [...IONIC, ...SHARED_PIPES, StatusBannerComponent],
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
        <div>
          <h2 class="ion-no-margin">Bonjour {{ session.me()?.firstName || session.displayName() }}</h2>
          @if (session.edition(); as edition) {
            <p class="muted ion-no-margin">{{ edition.name }} · {{ edition.phase | label: 'phase' }}</p>
          }
        </div>

        @if (registrationBanner(); as reg) {
          <div class="callout" [class.callout--warning]="reg.urgent" [class.callout--info]="!reg.urgent">
            <strong>Inscriptions ouvertes</strong> jusqu’au {{ reg.deadline | frDate }}
            @if (reg.daysLeft !== null) {
              ({{ reg.daysLeft <= 0 ? 'dernier jour' : 'J-' + reg.daysLeft }})
            }
          </div>
        }

        <div class="grid">
          @if (isStudent()) {
            <div class="panel">
              <h3>Mon équipe</h3>
              @if (myTeam() === undefined) {
                <ion-skeleton-text animated style="width: 60%" />
              } @else if (myTeam(); as team) {
                <div class="row row--between">
                  <strong>{{ team.name }}</strong>
                  <ion-badge [color]="teamCompliant() ? 'success' : 'warning'">{{
                    teamCompliant() ? 'Conforme' : 'À compléter'
                  }}</ion-badge>
                </div>
                <p class="muted small">
                  {{ team.memberEmails.length }} membre(s) · Encadrant : {{ team.supervisorName || 'non affecté' }}
                </p>
                <p class="small">Fiche projet : {{ sheetComplete() ? 'complète' : 'à compléter' }}</p>
              } @else {
                <p class="muted">Vous n’avez pas encore d’équipe.</p>
                @if (pendingInvitations() > 0) {
                  <ion-badge color="primary">{{ pendingInvitations() }} invitation(s) en attente</ion-badge>
                }
              }
              <ion-button fill="clear" size="small" routerLink="/app/team">Ouvrir</ion-button>
            </div>
          }

          @if (isEvaluator()) {
            <div class="panel">
              <h3>Mes évaluations</h3>
              <p class="ion-no-margin">
                <strong>{{ evaluationsTodo() }}</strong> à réaliser · {{ evaluationsDone() }} validée(s)
              </p>
              <ion-button fill="clear" size="small" routerLink="/app/evaluations">Ouvrir</ion-button>
            </div>
          }

          @if (isSupervisor()) {
            <div class="panel">
              <h3>Encadrement</h3>
              <p class="ion-no-margin">
                <strong>{{ supervised()?.length ?? 0 }}</strong> équipe(s) encadrée(s)
              </p>
              <ion-button fill="clear" size="small" routerLink="/app/supervision">Ouvrir</ion-button>
            </div>
          }

          @if (isExpert()) {
            <div class="panel">
              <h3>Mes rendez-vous</h3>
              <p class="ion-no-margin">
                <strong>{{ upcomingExpertBookings() }}</strong> rendez-vous à venir
              </p>
              <ion-button fill="clear" size="small" routerLink="/app/slots">Gérer mes créneaux</ion-button>
            </div>
          }

          @if (session.isStaff()) {
            <div class="panel">
              <h3>Backoffice</h3>
              <div class="row">
                <ion-button size="small" routerLink="/app/admin/dashboard"
                  ><ion-icon slot="start" name="speedometer-outline" />Tableau de bord</ion-button
                >
                <ion-button size="small" fill="outline" routerLink="/app/admin/teams">Équipes</ion-button>
                <ion-button size="small" fill="outline" routerLink="/app/admin/settings">Paramètres</ion-button>
              </div>
            </div>
          }
        </div>

        <div class="section-title">Prochaines activités</div>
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
              <ion-item [routerLink]="item.link" detail>
                <ion-icon slot="start" [name]="icons[item.kind]" color="primary" />
                <ion-label>
                  <h3>{{ item.title }}</h3>
                  <p>{{ item.start | frDate: 'range' : item.end }}{{ item.location ? ' · ' + item.location : '' }}</p>
                  <p>{{ item.subtitle }}</p>
                </ion-label>
              </ion-item>
            }
          </ion-list>
          <ion-button fill="clear" routerLink="/app/calendar">Voir tout le calendrier</ion-button>
        }
      </div>
    </ion-content>
  `,
})
export class HomePage {
  protected readonly session = inject(SessionService);
  protected readonly agenda = inject(AgendaService);
  private readonly data = inject(EditionData);
  protected readonly icons = AGENDA_ICONS;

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
