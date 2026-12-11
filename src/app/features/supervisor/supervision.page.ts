import { Component, computed, inject } from '@angular/core';

import { EditionData, live } from '../../core/data/edition-data.service';
import { SessionService } from '../../core/session/session.service';
import { checkComposition } from '../../domain/composition';
import type { Team } from '../../domain/models';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';

@Component({
  selector: 'app-supervision',
  imports: [...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-menu-button /></ion-buttons>
        <ion-title>Encadrement</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>
    <ion-content>
      <div class="page page--narrow">
        @if (teams() === undefined) {
          <ion-skeleton-text animated style="height: 80px" />
        } @else if (rows().length === 0) {
          <div class="empty">
            <ion-icon name="school-outline" />
            Aucune équipe ne vous est encore affectée.
          </div>
        } @else {
          <ion-list lines="full" class="panel ion-no-padding">
            @for (row of rows(); track row.team.id) {
              <ion-item [routerLink]="['/app/supervision', row.team.id]" detail>
                <ion-label class="ion-text-wrap">
                  <h3>{{ row.team.name }}</h3>
                  <p>
                    {{ row.team.memberEmails.length }} membre(s) ·
                    {{ row.team.sheet.title || 'Fiche projet non renseignée' }}
                  </p>
                </ion-label>
                <ion-badge slot="end" [color]="row.compliant ? 'success' : 'warning'">{{
                  row.compliant ? 'Équipe conforme' : 'Équipe à compléter'
                }}</ion-badge>
                @if (row.deposit) {
                  <ion-badge slot="end" [color]="row.deposit.color">Dépôt : {{ row.deposit.label }}</ion-badge>
                }
              </ion-item>
            }
          </ion-list>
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
      .map((team: Team) => ({
        team,
        compliant: !!e && checkComposition(Object.values(team.members), e.teamRules).compliant,
        deposit: e?.depositStatuses.find((s) => s.id === team.depositStatus) ?? null,
      }));
  });
}
