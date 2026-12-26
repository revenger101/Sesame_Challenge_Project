import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { TeamsRepository } from '../../../core/data/teams.repository';
import { compositionIssueLabel, UNPLACED_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import {
  planAutoAssignment,
  type AutoAssignPlan,
  type Candidate,
  type ExistingTeam,
} from '../../../domain/auto-assignment';
import { fullName } from '../../../domain/models';
import { counted } from '../../../domain/plural';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';

@Component({
  selector: 'app-auto-assign',
  imports: [FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button defaultHref="/app/admin/teams" text="" aria-label="Retour"
        /></ion-buttons>
        <ion-title>Affectation auto</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        <p class="ds-lead">Seuls les étudiants sans équipe sont placés : les membres actuels ne bougent pas.</p>

        @if (plan(); as p) {
          <div class="ds-band ds-band--4">
            <div>
              <b>{{ p.stats.candidates }}</b><span>sans équipe</span>
            </div>
            <div>
              <b>{{ p.stats.placed }}</b><span>{{ p.stats.placed > 1 ? 'placés' : 'placé' }}</span>
            </div>
            <div [class.ds-band__bad]="p.unplaced.length > 0">
              <b>{{ p.unplaced.length }}</b><span>non placé{{ p.unplaced.length > 1 ? 's' : '' }}</span>
            </div>
            <div>
              <b>{{ p.stats.compliantBefore }}→{{ p.stats.compliantAfter }}</b
              ><span>conformes</span>
            </div>
          </div>

          @if (p.stats.candidates === 0) {
            <div class="ds-card ds-empty">
              <div class="ds-empty__ill"><ion-icon name="checkmark-circle-outline" aria-hidden="true" /></div>
              <h3>Tous les étudiants ont une équipe</h3>
              <p>Il n’y a personne à placer.</p>
            </div>
          } @else {
            @if (p.unplaced.length > 0) {
              <h2 class="ds-sec">Non placés</h2>
              <ul class="ds-list">
                @for (u of p.unplaced; track u.candidate.email) {
                  <li class="ds-row">
                    <span class="ds-row__icon ds-row__icon--danger"
                      ><ion-icon name="person-remove-outline" aria-hidden="true"
                    /></span>
                    <span class="ds-row__main">
                      <span class="ds-row__title">{{ name(u.candidate) }} · {{ u.candidate.program || '?' }}</span>
                      <span class="ds-row__sub">{{ unplacedLabels[u.reason] }}</span>
                    </span>
                  </li>
                }
              </ul>
            }

            <h2 class="ds-sec">Changements prévus</h2>
            <ul class="ds-list">
              @for (t of changedTeams(); track t.id) {
                <li class="ds-row ds-row--top">
                  <app-avatar [name]="t.name" [team]="true" />
                  <span class="ds-row__main">
                    <span class="ds-row__title"
                      >{{ t.name }}
                      @if (t.isNew) {
                        <span class="ds-badge ds-badge--info">Nouvelle</span>
                      }
                    </span>
                    <span class="ds-row__sub">{{ addedText(t.added) }}</span>
                    @if (!t.report.compliant) {
                      <span class="ds-row__sub ds-warn-text">{{ issues(t.report) }}</span>
                    }
                  </span>
                  <span
                    [class]="
                      'ds-badge ' +
                      (t.report.compliant
                        ? 'ds-badge--ok'
                        : t.report.incompleteOnly
                          ? 'ds-badge--warn'
                          : 'ds-badge--danger')
                    "
                    >{{
                      t.report.compliant ? 'Conforme' : t.report.incompleteOnly ? 'Incomplète' : 'Non conforme'
                    }}</span
                  >
                </li>
              } @empty {
                <li class="ds-row"><span class="ds-row__sub">Aucune équipe ne change.</span></li>
              }
            </ul>
          }

          <details class="ds-card ds-details">
            <summary>
              <span class="ds-row__main">
                <span class="ds-row__title">Options</span>
                <span class="ds-row__sub"
                  >Nouvelles équipes : {{ createTeams() ? 'oui' : 'non' }} · au-delà des maximums :
                  {{ forcePlacement() ? 'oui' : 'non' }}</span
                >
              </span>
              <ion-icon class="ds-row__end" name="chevron-down-outline" aria-hidden="true" />
            </summary>
            <div class="ds-details__body stack">
              <ion-toggle [(ngModel)]="createTeams">Créer de nouvelles équipes</ion-toggle>
              <ion-toggle [(ngModel)]="forcePlacement">Placer tout le monde, même au-delà des maximums</ion-toggle>
              <ion-input
                fill="outline"
                label="Nom des nouvelles équipes"
                labelPlacement="stacked"
                helperText="Suivi d’un numéro : Équipe 1, Équipe 2…"
                [(ngModel)]="prefix"
              />
              <ion-input
                fill="outline"
                label="Numéro du tirage"
                labelPlacement="stacked"
                helperText="Un même numéro redonne toujours la même répartition."
                type="number"
                min="0"
                [(ngModel)]="seed"
              />
            </div>
          </details>

          <div class="ds-list ds-block">
            <div class="ds-row">
              <span class="ds-row__main">
                <span class="ds-row__title">Autre répartition</span>
                <span class="ds-row__sub">Tirage n° {{ seed() }}</span>
              </span>
              <button type="button" class="ds-link-btn" (click)="reshuffle()">
                <ion-icon name="shuffle-outline" aria-hidden="true" />Nouveau tirage
              </button>
            </div>
          </div>
        } @else {
          <ion-skeleton-text animated style="height: 76px; border-radius: 18px" />
        }
      </div>
    </ion-content>

    @if (plan(); as p) {
      @if (p.stats.candidates > 0) {
        <ion-footer class="ds-footbar">
          <div class="ds-savebar">
            <span class="ds-savebar__text">Rien n’est enregistré avant de valider.</span>
            <ion-button (click)="apply(p)" [disabled]="p.stats.placed === 0 || session.readOnly()">
              Appliquer {{ p.stats.placed }}
            </ion-button>
          </div>
        </ion-footer>
      }
    }
  `,
})
export class AutoAssignPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly repo = inject(TeamsRepository);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);

  protected readonly unplacedLabels = UNPLACED_LABELS;
  private readonly teams = live(this.data.teams$);
  private readonly roster = live(this.data.roster$);

  protected readonly createTeams = signal(true);
  protected readonly forcePlacement = signal(false);
  protected readonly prefix = signal('Équipe');
  protected readonly seed = signal(Math.floor(Math.random() * 1_000_000));

  private readonly rosterMap = computed(() => new Map((this.roster() ?? []).map((p) => [p.email, p])));

  protected readonly plan = computed<AutoAssignPlan | null>(() => {
    const teams = this.teams();
    const roster = this.roster();
    const e = this.session.edition();
    if (!teams || !roster || !e) return null;
    const ids = new Set(teams.map((t) => t.id));
    const existing: ExistingTeam[] = teams.map((t) => ({
      id: t.id,
      name: t.name,
      members: Object.entries(t.members).map(([email, m]) => ({ email, ...m })),
    }));
    const candidates: Candidate[] = roster
      .filter((p) => p.active && p.roles.includes('student') && (!p.teamId || !ids.has(p.teamId)))
      .map((p) => ({ email: p.email, firstName: p.firstName, lastName: p.lastName, program: p.program }));
    return planAutoAssignment(existing, candidates, e.teamRules, {
      createTeams: this.createTeams(),
      forcePlacement: this.forcePlacement(),
      newTeamPrefix: this.prefix().trim() || 'Équipe',
      seed: Number(this.seed()) || 1,
    });
  });

  protected readonly changedTeams = computed(() => (this.plan()?.teams ?? []).filter((t) => t.added.length > 0));

  /** « Bilel Mansouri, Salma Masmoudi (ING4) · Rania Kallel (LM3) »: the people added, by programme. */
  protected addedText(added: readonly Candidate[]): string {
    const groups = new Map<string, string[]>();
    for (const a of added) {
      const key = a.program || '?';
      groups.set(key, [...(groups.get(key) ?? []), fullName(a)]);
    }
    return [...groups].map(([program, names]) => `${names.join(', ')} (${program})`).join(' · ');
  }

  protected name(c: Candidate): string {
    return fullName(c);
  }

  protected issues(report: AutoAssignPlan['teams'][number]['report']): string {
    return report.issues.map(compositionIssueLabel).join(' · ');
  }

  protected reshuffle(): void {
    this.seed.set(Math.floor(Math.random() * 1_000_000));
  }

  protected async apply(plan: AutoAssignPlan): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    const ok = await this.ui.confirm({
      header: `Appliquer ${counted(plan.stats.placed, 'affectation')} ?`,
      message: `${counted(plan.stats.newTeams, 'équipe sera créée', 'équipes seront créées')}. Les étudiants affectés sont notifiés.`,
      confirmText: 'Appliquer',
    });
    if (!ok) return;
    const done = await this.ui.busy(() => this.repo.applyAutoAssignment(eid, plan, this.rosterMap()).then(() => true), {
      message: 'Affectation en cours…',
      success: 'Affectation appliquée.',
    });
    if (done) void this.router.navigateByUrl('/app/admin/teams');
  }
}
