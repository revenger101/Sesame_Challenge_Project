import { Component, computed, inject, input, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { catchError, of, switchMap } from 'rxjs';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EvaluationsRepository } from '../../../core/data/evaluations.repository';
import { TeamsRepository } from '../../../core/data/teams.repository';
import { compositionIssueLabel } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { type HasUnsavedChanges, warnOnUnload } from '../../../core/ui/unsaved-changes';
import { canJoin, checkComposition } from '../../../domain/composition';
import { fullName, type Evaluation, type ProjectSheet, type RosterEntry, type Team } from '../../../domain/models';
import { counted } from '../../../domain/plural';
import { normalizeKey } from '../../../domain/roster-import';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';
import { evaluationBadge } from '../../evaluator/evaluation-badge';

type Tab = 'info' | 'members' | 'evaluations' | 'follow';
type PickerKind = 'supervisor' | 'deposit' | 'prize';

interface PickOption {
  value: string | number | null;
  label: string;
  sub?: string;
}

interface Candidate {
  person: RosterEntry;
  current: Team | null;
  label: string;
}

function sheetOf(t: Team): ProjectSheet {
  return { title: t.sheet.title, need: t.sheet.need, solution: t.sheet.solution, moodleUrl: t.sheet.moodleUrl };
}

@Component({
  selector: 'app-team-detail',
  host: { '(window:beforeunload)': 'onUnload($event)' },
  imports: [FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button defaultHref="/app/admin/teams" text="" aria-label="Retour"
        /></ion-buttons>
        <ion-title>{{ team()?.name || 'Équipe' }}</ion-title>
        @if (team() && !session.readOnly()) {
          <ion-buttons slot="end">
            <ion-button (click)="openMenu()" aria-label="Plus d’actions sur l’équipe"
              ><ion-icon slot="icon-only" name="ellipsis-horizontal"
            /></ion-button>
          </ion-buttons>
        }
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        @if (teams() === undefined) {
          <ion-skeleton-text animated style="height: 140px; border-radius: 18px" />
        } @else if (!team()) {
          <div class="ds-card ds-empty">
            <div class="ds-empty__ill"><ion-icon name="alert-circle-outline" aria-hidden="true" /></div>
            <h3>Équipe introuvable</h3>
            <p>Elle a peut-être été supprimée.</p>
          </div>
        } @else {
          @let t = team()!;
          @let r = report()!;
          <p class="ds-lead">
            {{ t.memberEmails.length | counted: 'membre' }} · {{ composition() }} ·
            <span [class]="'ds-badge ' + complianceClass()">{{ complianceLabel() }}</span>
          </p>
          @if (r.issues.length > 0) {
            <ul class="ds-issues">
              @for (i of r.issues; track $index) {
                <li>{{ issueLabel(i) }}</li>
              }
            </ul>
          }

          <div class="ds-seg" role="tablist" aria-label="Sections de l’équipe">
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'info'" (click)="tab.set('info')">
              Infos
            </button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'members'" (click)="tab.set('members')">
              Membres · {{ members().length }}
            </button>
            <button
              type="button"
              role="tab"
              [attr.aria-selected]="tab() === 'evaluations'"
              (click)="tab.set('evaluations')"
            >
              Évaluations · {{ teamEvaluations().length }}
            </button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'follow'" (click)="tab.set('follow')">
              Suivi
            </button>
          </div>

          @switch (tab()) {
            @case ('info') {
              <ul class="ds-list">
                <li>
                  <button
                    type="button"
                    class="ds-row"
                    [disabled]="session.readOnly()"
                    (click)="picker.set('supervisor')"
                  >
                    <span class="ds-row__main"><span class="ds-row__title">Encadrant</span></span>
                    <span class="ds-row__value" [class.ds-warn-text]="!t.supervisorEmail">{{
                      t.supervisorName || t.supervisorEmail || 'À affecter'
                    }}</span>
                    <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
                  </button>
                </li>
                <li>
                  <button type="button" class="ds-row" [disabled]="session.readOnly()" (click)="picker.set('deposit')">
                    <span class="ds-row__main"><span class="ds-row__title">Dépôt Moodle</span></span>
                    <span class="ds-row__value">{{ depositLabel() }}</span>
                    <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
                  </button>
                </li>
                <li>
                  <ion-toggle
                    class="ds-row"
                    [checked]="t.finalist"
                    [disabled]="session.readOnly()"
                    (ionChange)="saveField({ finalist: $event.detail.checked })"
                    >Finaliste (pitch final)</ion-toggle
                  >
                </li>
                <li>
                  <button type="button" class="ds-row" [disabled]="session.readOnly()" (click)="picker.set('prize')">
                    <span class="ds-row__main"><span class="ds-row__title">Prix</span></span>
                    <span class="ds-row__value">{{ prizeLabel() }}</span>
                    <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
                  </button>
                </li>
              </ul>

              <div class="ds-sec ds-sec--split">
                <h2>Fiche projet</h2>
                @if (!editing() && !session.readOnly()) {
                  <button type="button" class="ds-link-btn" (click)="startEdit()">
                    <ion-icon name="create-outline" aria-hidden="true" />Modifier
                  </button>
                }
              </div>
              @if (editing() && sheet(); as f) {
                <div class="ds-card ds-card--pad stack">
                  <ion-input
                    fill="outline"
                    label="Titre du projet"
                    labelPlacement="stacked"
                    [maxlength]="120"
                    [ngModel]="f.title"
                    (ngModelChange)="editSheet('title', $event)"
                  />
                  <ion-textarea
                    fill="outline"
                    label="Besoin identifié"
                    labelPlacement="stacked"
                    [autoGrow]="true"
                    [ngModel]="f.need"
                    (ngModelChange)="editSheet('need', $event)"
                  />
                  <ion-textarea
                    fill="outline"
                    label="Solution envisagée"
                    labelPlacement="stacked"
                    [autoGrow]="true"
                    [ngModel]="f.solution"
                    (ngModelChange)="editSheet('solution', $event)"
                  />
                  <ion-input
                    fill="outline"
                    label="Lien Moodle"
                    labelPlacement="stacked"
                    type="url"
                    [ngModel]="f.moodleUrl"
                    (ngModelChange)="editSheet('moodleUrl', $event)"
                  />
                </div>
              } @else {
                <div class="ds-list">
                  <dl class="ds-field">
                    <dt>Titre</dt>
                    <dd>{{ t.sheet.title || '—' }}</dd>
                  </dl>
                  <dl class="ds-field">
                    <dt>Besoin</dt>
                    <dd class="ds-prewrap">{{ t.sheet.need || '—' }}</dd>
                  </dl>
                  <dl class="ds-field">
                    <dt>Solution</dt>
                    <dd class="ds-prewrap">{{ t.sheet.solution || '—' }}</dd>
                  </dl>
                  <dl class="ds-field">
                    <dt>Lien Moodle</dt>
                    <dd class="break">
                      @if (t.sheet.moodleUrl) {
                        <a [href]="t.sheet.moodleUrl" target="_blank" rel="noopener">{{ t.sheet.moodleUrl }}</a>
                      } @else {
                        Non renseigné
                      }
                    </dd>
                  </dl>
                </div>
              }
              <p class="ds-small ds-muted">
                Créée le {{ t.createdAt | frDate }} par {{ t.createdByEmail
                }}{{ t.autoAssigned ? ' (affectation automatique)' : '' }}.
              </p>
            }

            @case ('members') {
              <ul class="ds-list" aria-label="Membres">
                @for (m of members(); track m.email) {
                  <li class="ds-row">
                    <app-avatar [name]="m | fullName" />
                    <span class="ds-row__main">
                      <span class="ds-row__title">{{ m | fullName }}</span>
                      <span class="ds-row__sub break">{{ m.program || '—' }} · {{ m.email }}</span>
                    </span>
                    @if (!session.readOnly()) {
                      <button
                        type="button"
                        class="ds-icon-btn ds-icon-btn--danger"
                        (click)="removeMember(m.email)"
                        [attr.aria-label]="'Retirer ' + (m | fullName) + ' de l’équipe'"
                      >
                        <ion-icon name="person-remove-outline" aria-hidden="true" />
                      </button>
                    }
                  </li>
                } @empty {
                  <li class="ds-row"><span class="ds-row__sub">Aucun membre.</span></li>
                }
              </ul>
              @if (!session.readOnly()) {
                <ion-button class="ds-block" expand="block" fill="outline" (click)="openAdd()"
                  ><ion-icon slot="start" name="person-add-outline" />Ajouter un étudiant</ion-button
                >
              }
            }

            @case ('evaluations') {
              <ul class="ds-list">
                @for (ev of teamEvaluations(); track ev.id) {
                  <li>
                    <a class="ds-row" [routerLink]="['/app/evaluations', ev.id]">
                      <span class="ds-row__main">
                        <span class="ds-row__title"
                          >{{ ev.stage | label: 'stage' }} · {{ ev.evaluatorName || ev.evaluatorEmail }}</span
                        >
                        <span class="ds-row__sub"
                          >{{ ev.scheduledAt ? (ev.scheduledAt | frDate) : 'Horaire à confirmer'
                          }}{{ ev.room ? ' · ' + ev.room : '' }}
                          @if (outdatedMembers(ev)) {
                            · <span class="ds-warn-text">membres modifiés depuis l’affectation</span>
                          }
                        </span>
                      </span>
                      <span [class]="badge(ev).cls">{{ badge(ev).label }}</span>
                    </a>
                  </li>
                } @empty {
                  <li class="ds-row"><span class="ds-row__sub">Aucune évaluation affectée.</span></li>
                }
              </ul>
              @if (outdatedCount() > 0 && !session.readOnly()) {
                <ion-button class="ds-block" expand="block" fill="outline" (click)="syncMembers()">
                  <ion-icon slot="start" name="sync-outline" />Mettre à jour les membres ({{ outdatedCount() }})
                </ion-button>
              }
              <a class="ds-link-btn" routerLink="/app/admin/evaluations" style="margin-top: 12px">
                <ion-icon name="clipboard-outline" aria-hidden="true" />Affecter des évaluateurs
              </a>
            }

            @case ('follow') {
              <h2 class="ds-sec">Invitations en attente</h2>
              <ul class="ds-list">
                @for (inv of pendingInvitations(); track inv.id) {
                  <li class="ds-row">
                    <span class="ds-row__main">
                      <span class="ds-row__title break">{{ inv.toEmail }}</span>
                      <span class="ds-row__sub">par {{ inv.fromName }}</span>
                    </span>
                    @if (!session.readOnly()) {
                      <button type="button" class="ds-link-btn ds-link-btn--danger" (click)="cancelInvitation(inv.id)">
                        Annuler
                      </button>
                    }
                  </li>
                } @empty {
                  <li class="ds-row"><span class="ds-row__sub">Aucune.</span></li>
                }
              </ul>
              <h2 class="ds-sec">Rendez-vous experts</h2>
              <ul class="ds-list">
                @for (b of teamBookings(); track b.id) {
                  <li class="ds-row">
                    <span class="ds-row__icon ds-row__icon--booking"
                      ><ion-icon name="time-outline" aria-hidden="true"
                    /></span>
                    <span class="ds-row__main">
                      <span class="ds-row__title">{{ b.start | frDate: 'range' : b.end }}</span>
                      <span class="ds-row__sub">{{ b.topic || 'Sans sujet' }}</span>
                    </span>
                  </li>
                } @empty {
                  <li class="ds-row"><span class="ds-row__sub">Aucun rendez-vous.</span></li>
                }
              </ul>
              <h2 class="ds-sec">Conseils des évaluateurs</h2>
              @for (a of advice() ?? []; track a.id) {
                <div class="ds-card ds-card--pad ds-advice">
                  <p class="ds-prewrap">{{ a.text }}</p>
                  <div class="ds-split">
                    <span class="ds-small ds-muted">{{ a.evaluatorName }} · {{ a.at | frDate }}</span>
                    @if (!session.readOnly()) {
                      <button type="button" class="ds-link-btn ds-link-btn--danger" (click)="deleteAdvice(a.id)">
                        Supprimer
                      </button>
                    }
                  </div>
                </div>
              } @empty {
                <p class="ds-small ds-muted">Aucun conseil.</p>
              }
            }
          }

          <!-- Choice of supervisor, deposit status or prize -->
          <ion-modal
            class="ds-sheet"
            [isOpen]="picker() !== null"
            [initialBreakpoint]="1"
            [breakpoints]="[0, 1]"
            (didDismiss)="picker.set(null)"
          >
            <ng-template>
              <div class="ds-sheet__body">
                <h2>{{ pickerTitle() }}</h2>
                <div class="ds-choices ds-scroll" role="radiogroup" [attr.aria-label]="pickerTitle()">
                  @for (o of pickerOptions(); track o.value) {
                    <button
                      type="button"
                      role="radio"
                      class="ds-choice"
                      [attr.aria-checked]="pickerValue() === o.value"
                      (click)="pick(o.value)"
                    >
                      <span class="ds-choice__dot" aria-hidden="true"></span>
                      <span class="ds-row__main">
                        <span class="ds-row__title">{{ o.label }}</span>
                        @if (o.sub) {
                          <span class="ds-row__sub">{{ o.sub }}</span>
                        }
                      </span>
                    </button>
                  }
                </div>
              </div>
            </ng-template>
          </ion-modal>

          <!-- Add a student -->
          <ion-modal
            class="ds-sheet"
            [isOpen]="addOpen()"
            [initialBreakpoint]="1"
            [breakpoints]="[0, 1]"
            (didDismiss)="addOpen.set(false)"
          >
            <ng-template>
              <div class="ds-sheet__body">
                <h2>Ajouter un étudiant</h2>
                <p>Les étudiants sans équipe d’abord.</p>
                <ion-searchbar
                  class="ds-search"
                  placeholder="Nom, e-mail, formation"
                  aria-label="Chercher un étudiant"
                  [debounce]="150"
                  [value]="addQuery()"
                  (ionInput)="addQuery.set($event.detail.value ?? '')"
                />
                <ul class="ds-list ds-scroll">
                  @for (c of shownCandidates(); track c.person.email) {
                    <li>
                      <button type="button" class="ds-row" (click)="addMember(c)">
                        <app-avatar [name]="c.person | fullName" />
                        <span class="ds-row__main">
                          <span class="ds-row__title">{{ c.person | fullName }}</span>
                          <span class="ds-row__sub"
                            >{{ c.person.program ?? '?' }} ·
                            @if (c.current) {
                              <span class="ds-warn-text">équipe « {{ c.current.name }} »</span>
                            } @else {
                              sans équipe
                            }
                          </span>
                        </span>
                        <ion-icon class="ds-row__end" name="add-outline" aria-hidden="true" />
                      </button>
                    </li>
                  } @empty {
                    <li class="ds-row"><span class="ds-row__sub">Aucun étudiant trouvé.</span></li>
                  }
                </ul>
              </div>
            </ng-template>
          </ion-modal>
        }
      </div>
    </ion-content>

    @if (editing()) {
      <ion-footer class="ds-footbar">
        <div class="ds-savebar">
          <span class="ds-savebar__text">{{ sheetChanged() ? 'Fiche modifiée' : 'Aucune modification' }}</span>
          <ion-button fill="outline" (click)="cancelEdit()">Annuler</ion-button>
          <ion-button (click)="saveSheet()" [disabled]="!sheetChanged()">Enregistrer</ion-button>
        </div>
      </ion-footer>
    }
  `,
})
export class TeamDetailPage implements HasUnsavedChanges {
  /** Guarded by unsavedChangesGuard (navigation) and onUnload (reload / closing the tab). */
  hasUnsavedChanges(): boolean {
    return this.editing() && this.sheetChanged();
  }

  protected onUnload(event: BeforeUnloadEvent): void {
    warnOnUnload(this, event);
  }

  readonly teamId = input.required<string>();

  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly repo = inject(TeamsRepository);
  private readonly evaluationsRepo = inject(EvaluationsRepository);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);

  protected readonly badge = evaluationBadge;
  protected readonly issueLabel = compositionIssueLabel;

  protected readonly teams = live(this.data.teams$);
  private readonly roster = live(this.data.roster$);
  private readonly evaluations = live(this.data.evaluations$);
  private readonly bookings = live(this.data.bookings$);
  private readonly invitations = live(this.data.invitations$);

  protected readonly team = computed(() => (this.teams() ?? []).find((t) => t.id === this.teamId()) ?? null);
  protected readonly advice = live(
    toObservable(
      computed(() => (this.session.editionId() ? `${this.session.editionId()}|${this.teamId()}` : null)),
    ).pipe(
      switchMap((key) => {
        if (!key) return of([]);
        const [eid, teamId] = key.split('|');
        return this.repo.watchAdvice(eid, teamId).pipe(catchError(() => of([])));
      }),
    ),
  );

  protected readonly tab = signal<Tab>('info');
  protected readonly picker = signal<PickerKind | null>(null);
  protected readonly addOpen = signal(false);
  protected readonly addQuery = signal('');
  protected readonly editing = signal(false);
  protected readonly sheet = signal<ProjectSheet | null>(null);

  protected readonly depositStatuses = computed(() => this.session.edition()?.depositStatuses ?? []);
  protected readonly prizes = computed(() => this.session.edition()?.grading.prizes ?? []);

  protected readonly supervisors = computed(() => {
    const teams = this.teams() ?? [];
    return (this.roster() ?? [])
      .filter((p) => p.active && p.roles.includes('supervisor'))
      .map((p) => ({
        email: p.email,
        name: fullName(p),
        load: teams.filter((t) => t.supervisorEmail === p.email).length,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  protected readonly members = computed(() =>
    Object.entries(this.team()?.members ?? {})
      .map(([email, m]) => ({ email, ...m }))
      .sort((a, b) => a.lastName.localeCompare(b.lastName)),
  );

  protected readonly report = computed(() => {
    const t = this.team();
    const e = this.session.edition();
    return t && e ? checkComposition(Object.values(t.members), e.teamRules) : null;
  });

  private readonly teamById = computed(() => new Map((this.teams() ?? []).map((t) => [t.id, t])));

  /** Students not in this team: those without a team first. */
  protected readonly candidates = computed<Candidate[]>(() => {
    const t = this.team();
    if (!t) return [];
    const teams = this.teamById();
    return (this.roster() ?? [])
      .filter((p) => p.active && p.roles.includes('student') && !t.memberEmails.includes(p.email))
      .map((p) => {
        const current = p.teamId ? teams.get(p.teamId) : undefined;
        return {
          person: p,
          current: current ?? null,
          label: `${p.lastName} ${p.firstName} · ${p.program ?? '?'}${current ? ' — équipe « ' + current.name + ' »' : ' — sans équipe'}`,
        };
      })
      .sort((a, b) => Number(!!a.current) - Number(!!b.current) || a.label.localeCompare(b.label));
  });

  protected readonly shownCandidates = computed(() => {
    const q = normalizeKey(this.addQuery());
    const list = this.candidates();
    const hits = q
      ? list.filter((c) =>
          normalizeKey(`${c.person.firstName}${c.person.lastName}${c.person.email}${c.person.program ?? ''}`).includes(
            q,
          ),
        )
      : list;
    return hits.slice(0, 40);
  });

  private warningFor(c: Candidate): string | null {
    const t = this.team();
    const e = this.session.edition();
    if (!t || !e) return null;
    const check = canJoin(Object.values(t.members), c.person.program, e.teamRules);
    const parts: string[] = [];
    if (!check.ok) parts.push(`Composition : ${compositionIssueLabel(check.issue)}.`);
    if (c.current) parts.push(`Cet étudiant quittera l’équipe « ${c.current.name} ».`);
    return parts.join(' ') || null;
  }

  protected readonly composition = computed(() => {
    const t = this.team();
    const order = (this.session.edition()?.programs ?? []).map((p) => p.id);
    if (!t) return '';
    const counts: Record<string, number> = {};
    for (const m of Object.values(t.members)) counts[m.program ?? '?'] = (counts[m.program ?? '?'] ?? 0) + 1;
    const rank = (p: string) => (order.includes(p) ? order.indexOf(p) : order.length);
    return (
      Object.keys(counts)
        .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
        .map((p) => `${counts[p]} ${p}`)
        .join(' + ') || 'vide'
    );
  });

  protected complianceLabel(): string {
    const r = this.report();
    return !r ? '' : r.compliant ? 'Conforme' : r.incompleteOnly ? 'Incomplète' : 'Non conforme';
  }

  protected complianceClass(): string {
    const r = this.report();
    return r?.compliant ? 'ds-badge--ok' : r?.incompleteOnly ? 'ds-badge--warn' : 'ds-badge--danger';
  }

  /** A team without a status is at the first one of the list. */
  protected readonly depositLabel = computed(() => {
    const statuses = this.depositStatuses();
    const id = this.team()?.depositStatus ?? statuses[0]?.id;
    return statuses.find((s) => s.id === id)?.label ?? 'Non renseigné';
  });

  protected readonly prizeLabel = computed(() => {
    const rank = this.team()?.prizeRank;
    return rank ? (this.prizes().find((p) => p.rank === rank)?.label ?? `Prix ${rank}`) : 'Aucun';
  });

  protected readonly pickerTitle = computed(() => {
    switch (this.picker()) {
      case 'supervisor':
        return 'Encadrant';
      case 'deposit':
        return 'Statut du dépôt Moodle';
      case 'prize':
        return 'Prix';
      default:
        return '';
    }
  });

  protected readonly pickerOptions = computed<PickOption[]>(() => {
    switch (this.picker()) {
      case 'supervisor':
        return [
          { value: null, label: 'Aucun encadrant' },
          ...this.supervisors().map((s) => ({
            value: s.email,
            label: s.name,
            sub:
              s.load === 0 ? 'Aucune équipe encadrée' : `${counted(s.load, 'équipe')} encadrée${s.load > 1 ? 's' : ''}`,
          })),
        ];
      case 'deposit':
        return this.depositStatuses().map((s) => ({ value: s.id, label: s.label }));
      case 'prize':
        return [
          { value: null, label: 'Aucun prix' },
          ...this.prizes().map((p) => ({ value: p.rank, label: p.label, sub: `Bonus : +${p.bonus}` })),
        ];
      default:
        return [];
    }
  });

  protected readonly pickerValue = computed(() => {
    const t = this.team();
    switch (this.picker()) {
      case 'supervisor':
        return t?.supervisorEmail ?? null;
      case 'deposit':
        return t?.depositStatus ?? this.depositStatuses()[0]?.id ?? null;
      case 'prize':
        return t?.prizeRank ?? null;
      default:
        return null;
    }
  });

  protected async pick(value: string | number | null): Promise<void> {
    const kind = this.picker();
    const current = this.pickerValue();
    this.picker.set(null);
    if (value === current) return;
    if (kind === 'supervisor') {
      const s = this.supervisors().find((x) => x.email === value);
      await this.saveField({ supervisorEmail: s?.email ?? null, supervisorName: s?.name ?? null });
    } else if (kind === 'deposit') await this.saveField({ depositStatus: value as string | null });
    else if (kind === 'prize') await this.saveField({ prizeRank: value as number | null });
  }

  protected async saveField(changes: Parameters<TeamsRepository['update']>[2]): Promise<void> {
    const t = this.team();
    if (t) await this.ui.busy(() => this.repo.update(this.eid(), t, changes), { success: 'Équipe mise à jour.' });
  }

  protected readonly sheetChanged = computed(() => {
    const t = this.team();
    const f = this.sheet();
    return !!t && !!f && JSON.stringify(f) !== JSON.stringify(sheetOf(t));
  });

  protected editSheet(key: keyof ProjectSheet, value: string | null): void {
    this.sheet.update((f) => (f ? { ...f, [key]: value ?? '' } : f));
  }

  protected startEdit(): void {
    const t = this.team();
    if (!t) return;
    this.sheet.set(sheetOf(t));
    this.editing.set(true);
  }

  protected cancelEdit(): void {
    this.editing.set(false);
    this.sheet.set(null);
  }

  protected async saveSheet(): Promise<void> {
    const t = this.team();
    const f = this.sheet();
    if (!t || !f) return;
    const sheet = { ...f, updatedAt: new Date(), updatedByEmail: this.session.email() };
    const done = await this.ui.busy(() => this.repo.update(this.eid(), t, { sheet }).then(() => true), {
      success: 'Fiche projet enregistrée.',
    });
    if (done) this.cancelEdit();
  }

  protected openAdd(): void {
    this.addQuery.set('');
    this.addOpen.set(true);
  }

  protected async openMenu(): Promise<void> {
    const choice = await this.ui.menu({
      header: this.team()?.name,
      items: [
        { value: 'rename', label: 'Renommer l’équipe', icon: 'create-outline' },
        { value: 'delete', label: 'Supprimer l’équipe', icon: 'trash-outline', destructive: true },
      ],
    });
    if (choice === 'rename') await this.rename();
    else if (choice === 'delete') await this.deleteTeam();
  }

  private async rename(): Promise<void> {
    const t = this.team();
    if (!t) return;
    const name = await this.ui.prompt({
      header: 'Renommer l’équipe',
      placeholder: 'Nom de l’équipe',
      value: t.name,
      required: true,
    });
    if (name && name.trim() !== t.name) await this.saveField({ name: name.trim().slice(0, 60) });
  }

  protected async addMember(c: Candidate): Promise<void> {
    const t = this.team();
    if (!t) return;
    const warning = this.warningFor(c);
    this.addOpen.set(false);
    if (warning) {
      const ok = await this.ui.confirm({ header: 'Confirmer l’ajout ?', message: warning, confirmText: 'Ajouter' });
      if (!ok) return;
    }
    await this.ui.busy(() => this.repo.addMember(this.eid(), t, c.person, c.current), {
      success: 'Membre ajouté.',
    });
  }

  protected readonly teamEvaluations = computed(() =>
    (this.evaluations() ?? [])
      .filter((e) => e.teamId === this.teamId())
      .sort((a, b) => a.stage.localeCompare(b.stage) || a.evaluatorName.localeCompare(b.evaluatorName)),
  );
  protected readonly teamBookings = computed(() =>
    (this.bookings() ?? [])
      .filter((b) => b.teamId === this.teamId())
      .sort((a, b) => a.start.getTime() - b.start.getTime()),
  );
  protected readonly pendingInvitations = computed(() =>
    (this.invitations() ?? []).filter((i) => i.teamId === this.teamId() && i.status === 'pending'),
  );

  protected outdatedMembers(ev: Evaluation): boolean {
    const t = this.team();
    if (!t || ev.locked) return false;
    const a = Object.keys(ev.members).sort().join();
    const b = [...t.memberEmails].sort().join();
    return a !== b;
  }

  protected readonly outdatedCount = computed(
    () => this.teamEvaluations().filter((e) => this.outdatedMembers(e)).length,
  );

  private eid(): string {
    const eid = this.session.editionId();
    if (!eid) throw new Error('Aucune édition');
    return eid;
  }

  protected async removeMember(email: string): Promise<void> {
    const t = this.team();
    if (!t) return;
    const m = t.members[email];
    const ok = await this.ui.confirm({
      header: `Retirer ${fullName(m)} ?`,
      message: 'La personne redevient sans équipe.',
      confirmText: 'Retirer',
      destructive: true,
    });
    if (ok) await this.ui.busy(() => this.repo.removeMember(this.eid(), t, email));
  }

  protected async syncMembers(): Promise<void> {
    const t = this.team();
    if (!t) return;
    const outdated = this.teamEvaluations().filter((e) => this.outdatedMembers(e));
    await this.ui.busy(
      async () => {
        for (const ev of outdated) await this.evaluationsRepo.syncMembers(this.eid(), ev, t);
      },
      { success: 'Évaluations mises à jour.' },
    );
  }

  protected async cancelInvitation(id: string): Promise<void> {
    const inv = this.pendingInvitations().find((i) => i.id === id);
    if (inv) await this.ui.busy(() => this.repo.cancelInvitation(this.eid(), inv));
  }

  protected async deleteAdvice(adviceId: string): Promise<void> {
    if (await this.ui.confirm({ header: 'Supprimer ce conseil ?', confirmText: 'Supprimer', destructive: true })) {
      await this.ui.busy(() => this.repo.deleteAdvice(this.eid(), this.teamId(), adviceId));
    }
  }

  protected async deleteTeam(): Promise<void> {
    const t = this.team();
    if (!t) return;
    const evals = this.teamEvaluations().length;
    const ok = await this.ui.confirm({
      header: `Supprimer « ${t.name} » ?`,
      message: `${t.memberEmails.length < 2 ? 'Son membre redevient' : `Ses ${t.memberEmails.length} membres redeviennent`} sans équipe et ses invitations sont annulées.${evals ? ` Attention : ${evals === 1 ? 'une évaluation y est rattachée' : `${evals} évaluations y sont rattachées`}.` : ''}`,
      confirmText: 'Supprimer',
      destructive: true,
    });
    if (!ok) return;
    const done = await this.ui.busy(() => this.repo.deleteTeam(this.eid(), t).then(() => true), {
      success: 'Équipe supprimée.',
    });
    if (done) void this.router.navigateByUrl('/app/admin/teams');
  }
}
