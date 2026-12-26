import { Component, computed, inject, input, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { catchError, of, switchMap } from 'rxjs';

import { live } from '../../core/data/edition-data.service';
import { TeamsRepository } from '../../core/data/teams.repository';
import { compositionIssueLabel } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { checkComposition } from '../../domain/composition';
import { TypeLabelComponent } from '../../shared/ds';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { teamStatus } from '../../shared/team-status';
import { UI } from '../../shared/ui';

type Tab = 'team' | 'sheet' | 'advice';

/**
 * Read-only « Mon équipe » for the team's supervisor and its evaluators:
 * same card, same tabs, no editing; an e-mail button per member.
 */
@Component({
  selector: 'app-team-view',
  imports: [TypeLabelComponent, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="backHref()" /></ion-buttons>
        <ion-title>{{ team()?.name || 'Équipe' }}</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>
    <ion-content>
      <div class="page page--narrow">
        @if (team() === undefined) {
          <ion-skeleton-text animated style="height: 140px; border-radius: 18px" />
        } @else if (team(); as team) {
          <section class="ds-card ds-card--pad">
            <div class="ds-invite__who">
              <app-avatar [team]="true" class="initials--lg" [name]="team.name" />
              <div class="ds-row__main">
                <h2 class="ds-team__name">{{ team.name }}</h2>
                <span class="ds-row__sub">{{ team.sheet.title || 'Titre du projet à renseigner' }}</span>
                <span class="ds-row__sub"
                  >Encadrant : <strong>{{ team.supervisorName || team.supervisorEmail || 'non affecté' }}</strong></span
                >
              </div>
            </div>
            <div class="ds-badges" style="margin-top: 14px">
              @for (b of status()?.badges ?? []; track b.label) {
                <span [class]="b.cls">
                  @if (b.ok) {
                    <ion-icon name="checkmark" aria-hidden="true" />
                  }
                  {{ b.label }}
                </span>
              }
            </div>
            @if (issues().length > 0) {
              <ul class="ds-issues">
                @for (i of issues(); track $index) {
                  <li>{{ i }}</li>
                }
              </ul>
            }
          </section>

          <div class="ds-seg" role="tablist" aria-label="Sections de l’équipe" style="margin-top: 16px">
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'team'" (click)="tab.set('team')">
              Membres · {{ members().length }}
            </button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'sheet'" (click)="tab.set('sheet')">
              Fiche projet
            </button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'advice'" (click)="tab.set('advice')">
              Conseils{{ adviceList().length ? ' · ' + adviceList().length : '' }}
            </button>
          </div>

          @switch (tab()) {
            @case ('team') {
              <ul class="ds-list" aria-label="Membres">
                @for (m of members(); track m.email) {
                  <li class="ds-row">
                    <app-avatar [name]="m | fullName" />
                    <span class="ds-row__main">
                      <span class="ds-row__title">{{ m | fullName }}</span>
                      <span class="ds-row__sub">{{ m.program || 'Programme non renseigné' }}</span>
                    </span>
                    <a
                      class="ds-icon-btn"
                      [href]="'mailto:' + m.email"
                      [attr.aria-label]="'Écrire à ' + (m | fullName)"
                      [title]="m.email"
                      ><ion-icon name="mail-outline" aria-hidden="true"
                    /></a>
                  </li>
                }
              </ul>
              @if (members().length > 1) {
                <a class="ds-link-btn" [href]="mailAll()" style="margin-top: 12px">
                  <ion-icon name="mail-outline" aria-hidden="true" />Écrire à toute l’équipe
                </a>
              }
            }

            @case ('sheet') {
              <div class="ds-list">
                <dl class="ds-field">
                  <dt>Titre du projet</dt>
                  <dd>{{ team.sheet.title || '—' }}</dd>
                </dl>
                <dl class="ds-field">
                  <dt>Besoin identifié</dt>
                  <dd>{{ team.sheet.need || '—' }}</dd>
                </dl>
                <dl class="ds-field">
                  <dt>Solution envisagée</dt>
                  <dd>{{ team.sheet.solution || '—' }}</dd>
                </dl>
                <div class="ds-row">
                  <span class="ds-row__icon" [class.ds-row__icon--warn]="!team.sheet.moodleUrl"
                    ><ion-icon name="link-outline" aria-hidden="true"
                  /></span>
                  <span class="ds-row__main">
                    <span class="ds-row__title">Dépôt Moodle</span>
                    <span class="ds-row__sub break">
                      @if (team.sheet.moodleUrl) {
                        <a [href]="team.sheet.moodleUrl" target="_blank" rel="noopener">{{ team.sheet.moodleUrl }}</a>
                      } @else {
                        Pas encore de lien
                      }
                    </span>
                  </span>
                </div>
              </div>
              <p class="ds-note">
                <ion-icon name="information-circle-outline" aria-hidden="true" />
                Seuls les membres de l’équipe modifient la fiche.
              </p>
            }

            @case ('advice') {
              @if (adviceList().length === 0) {
                <div class="ds-card ds-empty">
                  <div class="ds-empty__ill"><ion-icon name="chatbubbles-outline" aria-hidden="true" /></div>
                  <h3>Pas encore de conseil</h3>
                  <p>Les conseils écrits par les évaluateurs après chaque passage apparaîtront ici.</p>
                </div>
              } @else {
                <div class="stack">
                  @for (a of adviceList(); track a.id) {
                    <article class="ds-card ds-card--pad">
                      <div class="ds-invite__who" style="margin-bottom: 10px">
                        <app-avatar [name]="a.evaluatorName" />
                        <div class="ds-row__main">
                          <span class="ds-row__title">{{ a.evaluatorName }}</span>
                          <span class="ds-row__sub">{{ a.stage | label: 'stage' }} · {{ a.at | frDate: 'day' }}</span>
                        </div>
                        <app-type type="jury" />
                      </div>
                      <p class="ds-advice">{{ a.text }}</p>
                    </article>
                  }
                </div>
              }
            }
          }
        } @else {
          <div class="ds-card ds-empty">
            <div class="ds-empty__ill"><ion-icon name="lock-closed-outline" aria-hidden="true" /></div>
            <h3>Équipe non accessible</h3>
            <p>Cette équipe n’existe plus ou ne vous est pas affectée.</p>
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

  protected readonly tab = signal<Tab>('team');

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
  private readonly advice = live(
    toObservable(this.key).pipe(
      switchMap((k) => (k ? this.repo.watchAdvice(k.eid, k.teamId).pipe(catchError(() => of([]))) : of([]))),
    ),
  );

  protected readonly backHref = computed(() =>
    this.session.hasRole('supervisor') || this.session.isStaff() ? '/app/supervision' : '/app/evaluations',
  );

  protected readonly members = computed(() =>
    Object.entries(this.team()?.members ?? {})
      .map(([email, m]) => ({ email, ...m }))
      .sort((a, b) => a.lastName.localeCompare(b.lastName)),
  );

  protected readonly status = computed(() => {
    const t = this.team();
    return t ? teamStatus(t, this.session.edition()) : null;
  });

  protected readonly issues = computed(() => {
    const t = this.team();
    const e = this.session.edition();
    return t && e ? checkComposition(Object.values(t.members), e.teamRules).issues.map(compositionIssueLabel) : [];
  });

  protected readonly adviceList = computed(() =>
    [...(this.advice() ?? [])].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0)),
  );

  protected mailAll(): string {
    return (
      'mailto:' +
      this.members()
        .map((m) => m.email)
        .join(',')
    );
  }
}
