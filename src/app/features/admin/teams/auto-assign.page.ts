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
import { counted, pluralOf } from '../../../domain/plural';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI, type Stat } from '../../../shared/ui';

@Component({
  selector: 'app-auto-assign',
  imports: [FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/app/admin/teams" /></ion-buttons>
        <ion-title>Affectation automatique</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page stack">
        <div class="panel">
          <p class="small ion-no-margin">
            Seuls les étudiants <strong>sans équipe</strong> sont affectés ; les membres actuels ne bougent pas. Les
            équipes existantes sont d’abord complétées jusqu’aux minimums, puis de nouvelles équipes sont créées, et le
            reste est réparti là où il y a de la place, en respectant les règles de composition de l’édition.
          </p>
          <div class="check-grid ion-margin-top">
            <ion-item><ion-toggle [(ngModel)]="createTeams">Créer de nouvelles équipes</ion-toggle></ion-item>
            <ion-item
              ><ion-toggle [(ngModel)]="forcePlacement"
                >Placer tout le monde, même au-delà des maximums</ion-toggle
              ></ion-item
            >
          </div>
          <div class="auto-fields">
            <ion-input
              fill="outline"
              label="Préfixe des nouvelles équipes"
              labelPlacement="stacked"
              [(ngModel)]="prefix"
            />
            <ion-input
              fill="outline"
              label="Numéro du tirage"
              labelPlacement="stacked"
              type="number"
              min="0"
              [(ngModel)]="seed"
            />
            <ion-button fill="outline" (click)="reshuffle()"
              ><ion-icon slot="start" name="shuffle-outline" />Nouveau tirage</ion-button
            >
          </div>
          <p class="hint">Un même numéro redonne toujours la même répartition.</p>
        </div>

        @if (plan(); as p) {
          <app-stats [items]="counts(p)" />

          @if (p.stats.candidates === 0) {
            <div class="empty"><ion-icon name="checkmark-circle-outline" />Tous les étudiants ont une équipe.</div>
          } @else {
            <div class="table-wrap">
              <table class="data data--cards">
                <thead>
                  <tr>
                    <th>Équipe</th>
                    <th>Ajouts</th>
                    <th class="num">Taille</th>
                    <th>Résultat</th>
                  </tr>
                </thead>
                <tbody>
                  @for (t of changedTeams(); track t.id) {
                    <tr>
                      <td>
                        <div class="who">
                          <app-avatar [name]="t.name" [team]="true" />
                          <span
                            ><span class="who__name">{{ t.name }}</span>
                            @if (t.isNew) {
                              <ion-badge color="primary">Nouvelle</ion-badge>
                            }
                          </span>
                        </div>
                      </td>
                      <td class="span" data-label="Ajouts">
                        @for (a of t.added; track a.email) {
                          <div>
                            {{ name(a) }} <span class="soft">· {{ a.program }}</span>
                          </div>
                        }
                      </td>
                      <td class="num" data-label="Taille">{{ t.members.length }}</td>
                      <td data-label="Résultat">
                        @if (t.report.compliant) {
                          <ion-badge color="success">Conforme</ion-badge>
                        } @else {
                          <ion-badge [color]="t.report.incompleteOnly ? 'warning' : 'danger'">{{
                            t.report.incompleteOnly ? 'Incomplète' : 'Non conforme'
                          }}</ion-badge>
                          <div class="small muted">{{ issues(t.report) }}</div>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            @if (p.unplaced.length > 0) {
              <div class="callout callout--danger">
                Non placés :
                <ul>
                  @for (u of p.unplaced; track u.candidate.email) {
                    <li>{{ name(u.candidate) }} ({{ u.candidate.program || '?' }}) — {{ unplacedLabels[u.reason] }}</li>
                  }
                </ul>
              </div>
            }

            <div class="form-actions">
              <ion-button (click)="apply(p)" [disabled]="p.stats.placed === 0 || session.readOnly()">
                <ion-icon slot="start" name="checkmark-outline" />Appliquer
                {{ p.stats.placed | counted: 'affectation' }}
              </ion-button>
            </div>
          }
        } @else {
          <ion-progress-bar type="indeterminate" />
        }
      </div>
    </ion-content>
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

  protected counts(p: AutoAssignPlan): Stat[] {
    const s = p.stats;
    const left = p.unplaced.length;
    return [
      { value: s.candidates, label: pluralOf(s.candidates, 'étudiant sans équipe', 'étudiants sans équipe') },
      { value: s.placed, label: pluralOf(s.placed, 'placé'), tone: s.placed ? 'success' : 'neutral' },
      { value: left, label: pluralOf(left, 'non placé', 'non placés'), tone: left ? 'danger' : 'neutral' },
      { value: s.newTeams, label: pluralOf(s.newTeams, 'nouvelle équipe', 'nouvelles équipes') },
      { value: `${s.compliantBefore} → ${s.compliantAfter}`, label: 'équipes conformes' },
    ];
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
