import { Component, computed, inject } from '@angular/core';

import { EditionData, live } from '../../core/data/edition-data.service';
import { SessionService } from '../../core/session/session.service';
import { MeButtonComponent } from '../../shared/ds';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { teamStatus } from '../../shared/team-status';
import { UI } from '../../shared/ui';

/** The supervisor's teams: one card each, with the same badges as « Mon équipe ». */
@Component({
  selector: 'app-supervision',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Encadrement</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>
    <ion-content>
      <div class="page page--narrow">
        @if (teams() === undefined) {
          <ion-skeleton-text animated style="height: 120px; border-radius: 18px" />
        } @else if (rows().length === 0) {
          <div class="ds-card ds-empty">
            <div class="ds-empty__ill"><ion-icon name="school-outline" aria-hidden="true" /></div>
            <h3>Pas encore d’équipe</h3>
            <p>La coordination vous affecte les équipes à encadrer. Elles apparaîtront ici.</p>
          </div>
        } @else {
          <p class="ds-lead">{{ rows().length | counted: 'équipe encadrée' : 'équipes encadrées' }}</p>
          <div class="stack">
            @for (row of rows(); track row.team.id) {
              <a class="ds-card ds-card--pad ds-card--link" [routerLink]="['/app/supervision', row.team.id]">
                <div class="ds-invite__who">
                  <app-avatar [team]="true" [name]="row.team.name" />
                  <div class="ds-row__main">
                    <span class="ds-row__title">{{ row.team.name }}</span>
                    <span class="ds-row__sub"
                      >{{ row.team.sheet.title || 'Sans titre' }} ·
                      {{ row.team.memberEmails.length | counted: 'membre' }}</span
                    >
                  </div>
                  <ion-icon class="ds-chev" name="chevron-forward-outline" aria-hidden="true" />
                </div>
                <div class="ds-badges" style="margin-top: 12px">
                  @for (b of row.status.badges; track b.label) {
                    <span [class]="b.cls">
                      @if (b.ok) {
                        <ion-icon name="checkmark" aria-hidden="true" />
                      }
                      {{ b.label }}
                    </span>
                  }
                </div>
              </a>
            }
          </div>
        }
      </div>
    </ion-content>
  `,
})
export class SupervisionPage {
  private readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  protected readonly teams = live(this.data.supervisedTeams$);

  protected readonly rows = computed(() => {
    const e = this.session.edition();
    return [...(this.teams() ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((team) => ({ team, status: teamStatus(team, e) }));
  });
}
