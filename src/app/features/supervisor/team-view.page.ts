import { Component, computed, inject, input } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { catchError, of, switchMap } from 'rxjs';

import { live } from '../../core/data/edition-data.service';
import { TeamsRepository } from '../../core/data/teams.repository';
import { compositionIssueLabel } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { checkComposition } from '../../domain/composition';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

/** Read-only view of a team for its supervisor and its evaluators. */
@Component({
  selector: 'app-team-view',
  imports: [...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/app/supervision" /></ion-buttons>
        <ion-title>{{ team()?.name || 'Équipe' }}</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>
    <ion-content>
      <div class="page page--narrow stack">
        @if (team() === undefined) {
          <ion-skeleton-text animated style="height: 120px" />
        } @else if (team(); as team) {
          <div class="panel">
            <div class="who">
              <app-avatar [team]="true" class="initials--lg" [name]="team.name" />
              <div class="who__text">
                <h2 class="ion-no-margin">{{ team.name }}</h2>
                <p class="muted small ion-no-margin">
                  Encadrant : {{ team.supervisorName || team.supervisorEmail || 'non affecté' }}
                </p>
              </div>
            </div>
            @if (issues().length > 0) {
              <div class="callout callout--warning ion-margin-top">
                <ul>
                  @for (i of issues(); track $index) {
                    <li>{{ i }}</li>
                  }
                </ul>
              </div>
            }
          </div>

          <div class="section-title">Membres ({{ members().length }})</div>
          <ion-list lines="full" class="panel ion-no-padding">
            @for (m of members(); track m.email) {
              <ion-item>
                <app-avatar slot="start" [name]="m | fullName" />
                <div class="item-flex">
                  <ion-label class="ion-text-wrap">
                    <h3>{{ m | fullName }}</h3>
                    <p class="break">{{ m.email }}</p>
                  </ion-label>
                  <div class="item-flex__side">
                    <ion-badge color="medium">{{ m.program || '—' }}</ion-badge>
                  </div>
                </div>
              </ion-item>
            }
          </ion-list>

          <div class="section-title">Fiche projet</div>
          <div class="panel">
            <dl class="deflist">
              <dt>Titre</dt>
              <dd>{{ team.sheet.title || '—' }}</dd>
              <dt>Besoin</dt>
              <dd class="prewrap">{{ team.sheet.need || '—' }}</dd>
              <dt>Solution</dt>
              <dd class="prewrap">{{ team.sheet.solution || '—' }}</dd>
              <dt>Dépôt Moodle</dt>
              <dd>
                @if (team.sheet.moodleUrl) {
                  <a [href]="team.sheet.moodleUrl" target="_blank" rel="noopener">{{ team.sheet.moodleUrl }}</a>
                } @else {
                  —
                }
              </dd>
            </dl>
          </div>

          <div class="section-title">Conseils des évaluateurs</div>
          @for (a of advice() ?? []; track a.id) {
            <div class="panel">
              <p class="prewrap ion-no-margin">{{ a.text }}</p>
              <p class="muted small">{{ a.evaluatorName }} · {{ a.stage | label: 'stage' }} · {{ a.at | frDate }}</p>
            </div>
          } @empty {
            <div class="empty">
              <ion-icon name="chatbubbles-outline" />
              Aucun conseil pour le moment.
            </div>
          }
        } @else {
          <div class="empty">
            <ion-icon name="lock-closed-outline" />
            Équipe introuvable ou non accessible.
          </div>
        }
      </div>
    </ion-content>
  `,
})
export class TeamViewPage {
  readonly teamId = input.required<string>();
  private readonly session = inject(SessionService);
  private readonly repo = inject(TeamsRepository);

  private readonly key = computed(() => {
    const eid = this.session.editionId();
    return eid ? { eid, teamId: this.teamId() } : null;
  });

  // A refused read (not my team) shows "not accessible" instead of breaking the page.
  protected readonly team = live(
    toObservable(this.key).pipe(
      switchMap((k) => (k ? this.repo.watch(k.eid, k.teamId).pipe(catchError(() => of(null))) : of(null))),
    ),
  );
  protected readonly advice = live(
    toObservable(this.key).pipe(
      switchMap((k) => (k ? this.repo.watchAdvice(k.eid, k.teamId).pipe(catchError(() => of([]))) : of([]))),
    ),
  );

  protected readonly members = computed(() =>
    Object.entries(this.team()?.members ?? {})
      .map(([email, m]) => ({ email, ...m }))
      .sort((a, b) => a.lastName.localeCompare(b.lastName)),
  );

  protected readonly issues = computed(() => {
    const t = this.team();
    const e = this.session.edition();
    return t && e ? checkComposition(Object.values(t.members), e.teamRules).issues.map(compositionIssueLabel) : [];
  });
}
