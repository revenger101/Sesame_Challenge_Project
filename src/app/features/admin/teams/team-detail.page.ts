import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { catchError, of, switchMap } from 'rxjs';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EvaluationsRepository } from '../../../core/data/evaluations.repository';
import { TeamsRepository } from '../../../core/data/teams.repository';
import { compositionIssueLabel, EVALUATION_STATUS_COLORS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { type HasUnsavedChanges, warnOnUnload } from '../../../core/ui/unsaved-changes';
import { canJoin, checkComposition } from '../../../domain/composition';
import { fullName, type Evaluation, type ProjectSheet, type RosterEntry, type Team } from '../../../domain/models';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';

interface TeamForm {
  name: string;
  supervisorEmail: string | null;
  depositStatus: string | null;
  finalist: boolean;
  prizeRank: number | null;
  sheet: ProjectSheet;
}

function toForm(t: Team): TeamForm {
  return {
    name: t.name,
    supervisorEmail: t.supervisorEmail,
    depositStatus: t.depositStatus,
    finalist: t.finalist,
    prizeRank: t.prizeRank,
    sheet: { title: t.sheet.title, need: t.sheet.need, solution: t.sheet.solution, moodleUrl: t.sheet.moodleUrl },
  };
}

@Component({
  selector: 'app-team-detail',
  host: { '(window:beforeunload)': 'onUnload($event)' },
  imports: [FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/app/admin/teams" /></ion-buttons>
        <ion-title>{{ team()?.name || 'Équipe' }}</ion-title>
        @if (team()) {
          <ion-buttons slot="end">
            <ion-button
              color="danger"
              (click)="deleteTeam()"
              [disabled]="session.readOnly()"
              title="Supprimer l’équipe"
              aria-label="Supprimer l’équipe"
              ><ion-icon slot="icon-only" name="trash-outline"
            /></ion-button>
          </ion-buttons>
        }
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page stack">
        @if (teams() === undefined) {
          <ion-progress-bar type="indeterminate" />
        } @else if (!team()) {
          <div class="empty"><ion-icon name="alert-circle-outline" />Équipe introuvable (supprimée ?).</div>
        } @else {
          @let t = team()!;
          <div class="grid grid--wide">
            <!-- Team fields -->
            <div class="panel">
              <h3>Informations</h3>
              @if (form(); as f) {
                <div class="form-grid">
                  <ion-item class="span"
                    ><ion-input label="Nom" labelPlacement="stacked" [maxlength]="60" [(ngModel)]="f.name"
                  /></ion-item>
                  <ion-item>
                    <ion-select
                      label="Encadrant"
                      labelPlacement="stacked"
                      interface="popover"
                      [(ngModel)]="f.supervisorEmail"
                    >
                      <ion-select-option [value]="null">Aucun</ion-select-option>
                      @for (s of supervisors(); track s.email) {
                        <ion-select-option [value]="s.email">{{ s.name }} ({{ s.load }})</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                  <ion-item>
                    <ion-select
                      label="Statut du dépôt"
                      labelPlacement="stacked"
                      interface="popover"
                      [(ngModel)]="f.depositStatus"
                    >
                      <ion-select-option [value]="null">Non renseigné</ion-select-option>
                      @for (s of depositStatuses(); track s.id) {
                        <ion-select-option [value]="s.id">{{ s.label }}</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                  <ion-item class="field-toggle"
                    ><ion-toggle [(ngModel)]="f.finalist">Finaliste (pitch final)</ion-toggle></ion-item
                  >
                  <ion-item>
                    <ion-select label="Prix" labelPlacement="stacked" interface="popover" [(ngModel)]="f.prizeRank">
                      <ion-select-option [value]="null">Aucun</ion-select-option>
                      @for (p of prizes(); track p.rank) {
                        <ion-select-option [value]="p.rank">{{ p.label }} (+{{ p.bonus }})</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                  <ion-item class="span"
                    ><ion-input label="Titre du projet" labelPlacement="stacked" [(ngModel)]="f.sheet.title"
                  /></ion-item>
                  <ion-item class="span"
                    ><ion-textarea label="Besoin" labelPlacement="stacked" [autoGrow]="true" [(ngModel)]="f.sheet.need"
                  /></ion-item>
                  <ion-item class="span"
                    ><ion-textarea
                      label="Solution"
                      labelPlacement="stacked"
                      [autoGrow]="true"
                      [(ngModel)]="f.sheet.solution"
                  /></ion-item>
                  <ion-item class="span"
                    ><ion-input label="Lien Moodle" labelPlacement="stacked" type="url" [(ngModel)]="f.sheet.moodleUrl"
                  /></ion-item>
                </div>
                <div class="form-actions">
                  <ion-button fill="clear" (click)="resetForm()">Annuler</ion-button>
                  <ion-button (click)="save()" [disabled]="session.readOnly() || !f.name.trim()"
                    >Enregistrer</ion-button
                  >
                </div>
              }
            </div>

            <!-- Members -->
            <div class="panel">
              <div class="panel__head">
                <h3>Membres ({{ t.memberEmails.length }})</h3>
                <ion-badge [color]="report()?.compliant ? 'success' : report()?.incompleteOnly ? 'warning' : 'danger'">
                  {{ report()?.compliant ? 'Conforme' : report()?.incompleteOnly ? 'Incomplète' : 'Non conforme' }}
                </ion-badge>
              </div>
              @if ((report()?.issues ?? []).length > 0) {
                <ul class="small">
                  @for (i of report()!.issues; track $index) {
                    <li>{{ issueLabel(i) }}</li>
                  }
                </ul>
              }
              <ion-list lines="full">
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
                    <ion-button
                      slot="end"
                      class="icon-btn"
                      fill="clear"
                      color="danger"
                      (click)="removeMember(m.email)"
                      [disabled]="session.readOnly()"
                      title="Retirer de l’équipe"
                      aria-label="Retirer de l’équipe"
                    >
                      <ion-icon slot="icon-only" name="person-remove-outline" />
                    </ion-button>
                  </ion-item>
                } @empty {
                  <p class="muted small">Aucun membre.</p>
                }
              </ion-list>
              <div class="row ion-margin-top">
                <ion-select
                  fill="outline"
                  style="flex: 1; min-width: 220px"
                  label="Ajouter un étudiant"
                  labelPlacement="stacked"
                  interface="popover"
                  [value]="candidate()"
                  (ionChange)="candidate.set($event.detail.value)"
                >
                  @for (c of candidates(); track c.person.email) {
                    <ion-select-option [value]="c.person.email">{{ c.label }}</ion-select-option>
                  }
                </ion-select>
                <ion-button (click)="addMember()" [disabled]="!candidate() || session.readOnly()"
                  ><ion-icon slot="start" name="person-add-outline" />Ajouter</ion-button
                >
              </div>
              @if (candidateWarning()) {
                <div class="callout callout--warning">{{ candidateWarning() }}</div>
              }
            </div>

            <!-- Evaluations -->
            <div class="panel">
              <h3>Évaluations</h3>
              @for (ev of teamEvaluations(); track ev.id) {
                <ion-item [routerLink]="['/app/evaluations', ev.id]" detail lines="full">
                  <div class="item-flex">
                    <ion-label class="ion-text-wrap">
                      <h3>{{ ev.evaluatorName || ev.evaluatorEmail }}</h3>
                      <p>{{ ev.stage | label: 'stage' }}</p>
                      <p>
                        {{ ev.scheduledAt ? (ev.scheduledAt | frDate) : 'Horaire à confirmer'
                        }}{{ ev.room ? ' · ' + ev.room : '' }}
                      </p>
                      @if (outdatedMembers(ev)) {
                        <p><ion-text color="warning">Membres modifiés depuis l’affectation</ion-text></p>
                      }
                    </ion-label>
                    <div class="item-flex__side">
                      <ion-badge [color]="statusColors[ev.status]">{{
                        ev.status | label: 'evaluationStatus'
                      }}</ion-badge>
                    </div>
                  </div>
                </ion-item>
              } @empty {
                <p class="muted small">Aucune évaluation affectée.</p>
              }
              @if (outdatedCount() > 0) {
                <ion-button size="small" fill="outline" (click)="syncMembers()" [disabled]="session.readOnly()">
                  <ion-icon slot="start" name="sync-outline" />Mettre à jour les membres ({{ outdatedCount() }})
                </ion-button>
              }
              <ion-button class="ion-margin-top" fill="outline" routerLink="/app/admin/evaluations"
                ><ion-icon slot="start" name="clipboard-outline" />Affecter des évaluateurs</ion-button
              >
            </div>

            <!-- Invitations, bookings, advice -->
            <div class="panel">
              <h3>Invitations en attente</h3>
              @for (inv of pendingInvitations(); track inv.id) {
                <div class="row row--between small">
                  <span class="break"
                    >{{ inv.toEmail }} <span class="muted">· par {{ inv.fromName }}</span></span
                  >
                  <ion-button
                    size="small"
                    fill="clear"
                    color="danger"
                    (click)="cancelInvitation(inv.id)"
                    [disabled]="session.readOnly()"
                    >Annuler</ion-button
                  >
                </div>
              } @empty {
                <p class="muted small">Aucune.</p>
              }
              <div class="section-title">Rendez-vous experts</div>
              @for (b of teamBookings(); track b.id) {
                <p class="small ion-no-margin">
                  {{ b.start | frDate: 'range' : b.end }} — {{ b.topic || 'sans sujet' }}
                </p>
              } @empty {
                <p class="muted small">Aucun rendez-vous.</p>
              }
              <div class="section-title">Conseils des évaluateurs</div>
              @for (a of advice() ?? []; track a.id) {
                <div class="callout callout--info">
                  <p class="ion-no-margin prewrap">{{ a.text }}</p>
                  <div class="row row--between">
                    <span class="muted small">{{ a.evaluatorName }} · {{ a.at | frDate }}</span>
                    <ion-button
                      size="small"
                      fill="clear"
                      color="danger"
                      (click)="deleteAdvice(a.id)"
                      [disabled]="session.readOnly()"
                      >Supprimer</ion-button
                    >
                  </div>
                </div>
              } @empty {
                <p class="muted small">Aucun conseil.</p>
              }
            </div>
          </div>
          <p class="muted small">
            Créée le {{ t.createdAt | frDate }} par {{ t.createdByEmail
            }}{{ t.autoAssigned ? ' (affectation automatique)' : '' }}.
          </p>
        }
      </div>
    </ion-content>
  `,
})
export class TeamDetailPage implements HasUnsavedChanges {
  /** Guarded by unsavedChangesGuard (navigation) and onUnload (reload / closing the tab). */
  hasUnsavedChanges(): boolean {
    const t = this.team();
    const f = this.form();
    if (!t || !f) return false;
    return JSON.stringify({ ...f, name: f.name.trim() }) !== JSON.stringify(toForm(t));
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

  protected readonly statusColors = EVALUATION_STATUS_COLORS;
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

  protected readonly form = signal<TeamForm | null>(null);
  protected readonly candidate = signal<string | null>(null);
  private loadedFor = '';

  constructor() {
    // Loads the form once per team (not on every remote change, to keep edits).
    effect(() => {
      const t = this.team();
      if (!t) return;
      untracked(() => {
        if (this.loadedFor === t.id) return;
        this.loadedFor = t.id;
        this.form.set(toForm(t));
      });
    });
  }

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
  protected readonly candidates = computed(() => {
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

  protected readonly candidateWarning = computed(() => {
    const t = this.team();
    const e = this.session.edition();
    const c = this.candidates().find((x) => x.person.email === this.candidate());
    if (!t || !e || !c) return null;
    const check = canJoin(Object.values(t.members), c.person.program, e.teamRules);
    const parts: string[] = [];
    if (!check.ok) parts.push(`Composition : ${compositionIssueLabel(check.issue)}.`);
    if (c.current) parts.push(`Cet étudiant quittera l’équipe « ${c.current.name} ».`);
    return parts.join(' ') || null;
  });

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

  protected resetForm(): void {
    const t = this.team();
    if (t) this.form.set(toForm(t));
  }

  protected async save(): Promise<void> {
    const t = this.team();
    const f = this.form();
    if (!t || !f) return;
    const supervisor = this.supervisors().find((s) => s.email === f.supervisorEmail);
    const sheetChanged = JSON.stringify(f.sheet) !== JSON.stringify(toForm(t).sheet);
    const changes: Parameters<TeamsRepository['update']>[2] = {
      name: f.name.trim(),
      supervisorEmail: f.supervisorEmail,
      supervisorName: supervisor?.name ?? (f.supervisorEmail ? t.supervisorName : null),
      depositStatus: f.depositStatus,
      finalist: f.finalist,
      prizeRank: f.prizeRank,
      ...(sheetChanged ? { sheet: { ...f.sheet, updatedAt: new Date(), updatedByEmail: this.session.email() } } : {}),
    };
    if (f.supervisorEmail === t.supervisorEmail) {
      delete changes.supervisorEmail;
      delete changes.supervisorName;
    }
    await this.ui.busy(() => this.repo.update(this.eid(), t, changes), { success: 'Équipe mise à jour.' });
  }

  protected async addMember(): Promise<void> {
    const t = this.team();
    const c = this.candidates().find((x) => x.person.email === this.candidate());
    if (!t || !c) return;
    if (this.candidateWarning()) {
      const ok = await this.ui.confirm({
        header: 'Confirmer l’ajout ?',
        message: this.candidateWarning()!,
        confirmText: 'Ajouter',
      });
      if (!ok) return;
    }
    const done = await this.ui.busy(
      () => this.repo.addMember(this.eid(), t, c.person as RosterEntry, c.current).then(() => true),
      { success: 'Membre ajouté.' },
    );
    if (done) this.candidate.set(null);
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
