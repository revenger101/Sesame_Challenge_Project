import { Component, computed, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, of, switchMap } from 'rxjs';

import { EditionData, live } from '../../core/data/edition-data.service';
import { TeamsRepository } from '../../core/data/teams.repository';
import { compositionIssueLabel } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import { checkComposition, remainingCapacity } from '../../domain/composition';
import type { Invitation, ProjectSheet } from '../../domain/models';
import { isValidEmail } from '../../domain/roster-import';
import { MeButtonComponent } from '../../shared/ds';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

type Tab = 'team' | 'sheet' | 'advice';

const URL_RE = /^https?:\/\/\S+$/i;

@Component({
  selector: 'app-team',
  imports: [MeButtonComponent, FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Mon équipe</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      @if (team()) {
        <ion-toolbar>
          <ion-segment [value]="tab()" (ionChange)="tab.set($any($event.detail.value))">
            <ion-segment-button value="team">Équipe</ion-segment-button>
            <ion-segment-button value="sheet">Fiche projet</ion-segment-button>
            <ion-segment-button value="advice">Conseils</ion-segment-button>
          </ion-segment>
        </ion-toolbar>
      }
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow stack">
        @if (team() === undefined) {
          <ion-skeleton-text animated style="height: 120px" />
        } @else if (team(); as team) {
          @switch (tab()) {
            @case ('team') {
              <div class="panel">
                <div class="panel__head">
                  <div class="who">
                    <app-avatar [team]="true" class="initials--lg" [name]="team.name" />
                    <div class="who__text">
                      <h2>{{ team.name }}</h2>
                      <p class="muted small ion-no-margin">
                        Encadrant : {{ team.supervisorName || team.supervisorEmail || 'pas encore affecté' }}
                      </p>
                    </div>
                  </div>
                  @if (canEditTeam()) {
                    <ion-button fill="clear" (click)="rename()" title="Renommer l’équipe" aria-label="Renommer l’équipe"
                      ><ion-icon slot="icon-only" name="create-outline"
                    /></ion-button>
                  }
                </div>
                @if (depositStatus(); as status) {
                  <p class="small row">
                    Dépôt Moodle <ion-badge [color]="status.color">{{ status.label }}</ion-badge>
                  </p>
                }
                @if (report(); as r) {
                  @if (r.compliant) {
                    <div class="callout callout--success">Composition conforme au règlement.</div>
                  } @else {
                    <div
                      class="callout"
                      [class.callout--warning]="r.incompleteOnly"
                      [class.callout--danger]="!r.incompleteOnly"
                    >
                      {{ r.incompleteOnly ? 'Équipe incomplète' : 'Composition non conforme' }}
                      <ul>
                        @for (issue of r.issues; track $index) {
                          <li>{{ issueLabel(issue) }}</li>
                        }
                      </ul>
                    </div>
                  }
                }
                @if (capacityText()) {
                  <p class="small muted">Places restantes : {{ capacityText() }}</p>
                }
              </div>

              <div class="section-title">Membres ({{ team.memberEmails.length }})</div>
              <ion-list lines="full" class="panel ion-no-padding">
                @for (m of members(); track m.email) {
                  <ion-item>
                    <app-avatar slot="start" [name]="m | fullName" />
                    <div class="item-flex">
                      <ion-label class="ion-text-wrap">
                        <h3>{{ m | fullName }}{{ m.email === session.email() ? ' (moi)' : '' }}</h3>
                        <p class="break">{{ m.email }}</p>
                      </ion-label>
                      <div class="item-flex__side">
                        <ion-badge color="medium">{{ m.program || '—' }}</ion-badge>
                      </div>
                    </div>
                  </ion-item>
                }
              </ion-list>

              @if (canEditTeam()) {
                <div class="section-title">Inviter un membre</div>
                <div class="panel">
                  <form class="row" (ngSubmit)="invite()">
                    <ion-input
                      class="ion-flex-1"
                      style="flex: 1; min-width: 220px"
                      fill="outline"
                      label="Adresse institutionnelle"
                      labelPlacement="floating"
                      type="email"
                      name="inviteEmail"
                      [(ngModel)]="inviteEmail"
                    />
                    <ion-button type="submit" [disabled]="!isValidEmail(inviteEmail().trim().toLowerCase())"
                      ><ion-icon slot="start" name="send-outline" />Inviter</ion-button
                    >
                  </form>
                  <p class="hint">
                    La personne invitée accepte depuis son application. La composition est vérifiée à l’acceptation.
                  </p>
                </div>
              }

              @if (sentInvitations().length > 0) {
                <div class="section-title">Invitations envoyées</div>
                <ion-list lines="full" class="panel ion-no-padding">
                  @for (inv of sentInvitations(); track inv.id) {
                    <ion-item>
                      <ion-icon slot="start" name="mail-outline" aria-hidden="true" />
                      <div class="item-flex">
                        <ion-label class="ion-text-wrap">
                          <h3 class="break">{{ inv.toEmail }}</h3>
                          <p>Par {{ inv.fromName }} · {{ inv.createdAt | frDate }}</p>
                        </ion-label>
                        <div class="item-flex__side">
                          <ion-badge [color]="inv.status === 'pending' ? 'warning' : 'medium'">{{
                            inv.status | label: 'invitationStatus'
                          }}</ion-badge>
                          @if (inv.status === 'pending' && canEditTeam()) {
                            <ion-button fill="clear" color="danger" (click)="cancelInvitation(inv)">Annuler</ion-button>
                          }
                        </div>
                      </div>
                    </ion-item>
                  }
                </ion-list>
              }

              @if (canEditTeam()) {
                <ion-button color="danger" fill="outline" (click)="leave()" class="ion-margin-top">
                  <ion-icon slot="start" name="exit-outline" />
                  {{ team.memberEmails.length <= 1 ? 'Supprimer l’équipe' : 'Quitter l’équipe' }}
                </ion-button>
              } @else {
                <p class="muted small">Les inscriptions sont closes : seule la coordination peut modifier l’équipe.</p>
              }
            }

            @case ('sheet') {
              <div class="panel">
                <div class="panel__head">
                  <h3>Fiche projet</h3>
                  @if (session.sheetEditable() && !draft()) {
                    <ion-button size="small" (click)="editSheet()"
                      ><ion-icon slot="start" name="create-outline" />Modifier</ion-button
                    >
                  }
                </div>
                @if (draft(); as d) {
                  <form (ngSubmit)="saveSheet()">
                    <div class="form-grid">
                      <ion-item class="span">
                        <ion-input
                          label="Titre provisoire du projet"
                          labelPlacement="stacked"
                          name="title"
                          [maxlength]="120"
                          [(ngModel)]="d.title"
                        />
                      </ion-item>
                      <ion-item class="span">
                        <ion-textarea
                          label="Besoin identifié"
                          labelPlacement="stacked"
                          name="need"
                          [autoGrow]="true"
                          [maxlength]="2000"
                          [(ngModel)]="d.need"
                        />
                      </ion-item>
                      <ion-item class="span">
                        <ion-textarea
                          label="Solution envisagée"
                          labelPlacement="stacked"
                          name="solution"
                          [autoGrow]="true"
                          [maxlength]="2000"
                          [(ngModel)]="d.solution"
                        />
                      </ion-item>
                      <ion-item class="span">
                        <ion-input
                          label="Lien du dépôt Moodle"
                          labelPlacement="stacked"
                          type="url"
                          name="moodleUrl"
                          placeholder="https://…"
                          [(ngModel)]="d.moodleUrl"
                        />
                      </ion-item>
                    </div>
                    @if (d.moodleUrl && !urlOk(d.moodleUrl)) {
                      <div class="callout callout--danger">Le lien Moodle doit commencer par https://</div>
                    }
                    <div class="form-actions">
                      <ion-button fill="clear" (click)="draft.set(null)">Annuler</ion-button>
                      <ion-button type="submit" [disabled]="!!d.moodleUrl && !urlOk(d.moodleUrl)"
                        >Enregistrer</ion-button
                      >
                    </div>
                  </form>
                } @else {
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
                  @if (team.sheet.updatedAt) {
                    <p class="muted small">
                      Modifiée le {{ team.sheet.updatedAt | frDate }} par {{ team.sheet.updatedByEmail }}
                    </p>
                  }
                  @if (!session.sheetEditable()) {
                    <p class="muted small">La fiche n’est plus modifiable (date limite atteinte).</p>
                  } @else if (sheetDeadline()) {
                    <p class="muted small">Modifiable jusqu’au {{ sheetDeadline() | frDate }}.</p>
                  }
                }
              </div>
            }

            @case ('advice') {
              @if ((advice() ?? []).length === 0) {
                <div class="empty">
                  <ion-icon name="chatbubbles-outline" />
                  Les conseils des évaluateurs apparaîtront ici.
                </div>
              } @else {
                @for (a of advice(); track a.id) {
                  <div class="panel">
                    <p class="prewrap ion-no-margin">{{ a.text }}</p>
                    <p class="muted small">
                      {{ a.evaluatorName }} · {{ a.stage | label: 'stage' }} · {{ a.at | frDate }}
                    </p>
                  </div>
                }
              }
            }
          }
        } @else {
          <!-- No team yet -->
          <div class="panel">
            <h3>Vous n’avez pas encore d’équipe</h3>
            @if (session.registrationOpen()) {
              <p class="small">Créez votre équipe puis invitez vos camarades, ou acceptez une invitation reçue.</p>
              <form class="row" (ngSubmit)="create()">
                <ion-input
                  style="flex: 1; min-width: 200px"
                  fill="outline"
                  label="Nom de l’équipe"
                  labelPlacement="floating"
                  name="teamName"
                  [maxlength]="60"
                  [(ngModel)]="teamName"
                />
                <ion-button type="submit" [disabled]="!teamName().trim()"
                  ><ion-icon slot="start" name="add-outline" />Créer</ion-button
                >
              </form>
            } @else {
              <p class="small">
                Les inscriptions sont closes. La coordination affectera les étudiants sans équipe ; vous recevrez une
                notification.
              </p>
            }
          </div>

          <div class="section-title">Invitations reçues</div>
          @if (receivedPending().length === 0) {
            <p class="muted small">Aucune invitation en attente.</p>
          } @else {
            <ion-list lines="full" class="panel ion-no-padding">
              @for (inv of receivedPending(); track inv.id) {
                <ion-item>
                  <app-avatar slot="start" [name]="inv.teamName" [team]="true" />
                  <div class="item-flex">
                    <ion-label class="ion-text-wrap">
                      <h3>{{ inv.teamName }}</h3>
                      <p>Invitation de {{ inv.fromName }} · {{ inv.createdAt | frDate }}</p>
                    </ion-label>
                    @if (session.registrationOpen()) {
                      <div class="item-flex__side">
                        <ion-button fill="clear" color="medium" (click)="decline(inv)">Refuser</ion-button>
                        <ion-button (click)="accept(inv)">Accepter</ion-button>
                      </div>
                    }
                  </div>
                </ion-item>
              }
            </ion-list>
          }
        }
      </div>
    </ion-content>
  `,
})
export class TeamPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly repo = inject(TeamsRepository);
  private readonly ui = inject(UiService);
  protected readonly isValidEmail = isValidEmail;

  protected readonly tab = signal<Tab>('team');
  protected readonly teamName = signal('');
  protected readonly inviteEmail = signal('');
  protected readonly draft = signal<ProjectSheet | null>(null);

  protected readonly team = live(this.data.myTeam$);
  private readonly teamInvitations = live(this.data.myTeamInvitations$);
  private readonly received = live(this.data.myInvitations$);
  protected readonly advice = live(
    toObservable(
      computed(() =>
        this.session.editionId() && this.team()?.id ? `${this.session.editionId()}|${this.team()!.id}` : null,
      ),
    ).pipe(
      switchMap((key) => {
        if (!key) return of([]);
        const [eid, teamId] = key.split('|');
        return this.repo.watchAdvice(eid, teamId).pipe(catchError(() => of([])));
      }),
    ),
  );

  private readonly edition = this.session.edition;
  protected readonly sheetDeadline = computed(
    () => this.edition()?.dates.sheetDeadline ?? this.edition()?.dates.registrationDeadline ?? null,
  );
  protected readonly canEditTeam = computed(() => this.session.registrationOpen() && !this.session.readOnly());

  protected readonly members = computed(() => {
    const t = this.team();
    if (!t) return [];
    return Object.entries(t.members)
      .map(([email, m]) => ({ email, ...m }))
      .sort((a, b) => a.lastName.localeCompare(b.lastName));
  });

  protected readonly report = computed(() => {
    const t = this.team();
    const e = this.edition();
    return t && e ? checkComposition(Object.values(t.members), e.teamRules) : null;
  });

  protected readonly capacityText = computed(() => {
    const t = this.team();
    const e = this.edition();
    if (!t || !e) return '';
    return Object.entries(remainingCapacity(Object.values(t.members), e.teamRules))
      .filter(([, n]) => n > 0)
      .map(([p, n]) => `${n} ${p}`)
      .join(', ');
  });

  protected readonly depositStatus = computed(() => {
    const t = this.team();
    return t?.depositStatus ? (this.edition()?.depositStatuses.find((s) => s.id === t.depositStatus) ?? null) : null;
  });

  protected readonly sentInvitations = computed(() =>
    [...(this.teamInvitations() ?? [])]
      .filter((i) => i.status !== 'cancelled')
      .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)),
  );
  protected readonly receivedPending = computed(() => (this.received() ?? []).filter((i) => i.status === 'pending'));

  protected issueLabel = compositionIssueLabel;
  protected urlOk = (url: string): boolean => URL_RE.test(url.trim());

  private context() {
    const eid = this.session.editionId();
    const edition = this.edition();
    const me = this.session.me();
    if (!eid || !edition || !me) throw new Error('Session incomplète');
    return { eid, edition, me };
  }

  protected async create(): Promise<void> {
    const { eid, edition, me } = this.context();
    const ok = await this.ui.busy(() => this.repo.createTeam(eid, edition, this.teamName(), me), {
      success: 'Équipe créée.',
    });
    if (ok) this.teamName.set('');
  }

  protected async rename(): Promise<void> {
    const team = this.team();
    if (!team) return;
    const name = await this.ui.prompt({ header: 'Renommer l’équipe', value: team.name, required: true });
    if (name && name !== team.name)
      await this.ui.busy(() => this.repo.rename(this.context().eid, team.id, name.slice(0, 60)));
  }

  protected async invite(): Promise<void> {
    const team = this.team();
    if (!team) return;
    const { eid, edition, me } = this.context();
    const email = this.inviteEmail().trim().toLowerCase();
    const existing = (this.teamInvitations() ?? []).find((i) => i.toEmail === email && i.status === 'pending');
    if (existing) {
      void this.ui.toast('Une invitation est déjà en attente pour cette adresse.', 'warning');
      return;
    }
    const done = await this.ui.busy(() => this.repo.invite(eid, edition, team, email, me).then(() => true), {
      success: `Invitation envoyée à ${email}.`,
    });
    if (done) this.inviteEmail.set('');
  }

  protected async cancelInvitation(inv: Invitation): Promise<void> {
    await this.ui.busy(() => this.repo.cancelInvitation(this.context().eid, inv));
  }

  protected async accept(inv: Invitation): Promise<void> {
    const { eid, edition, me } = this.context();
    const ok = await this.ui.confirm({
      header: `Rejoindre « ${inv.teamName} » ?`,
      message: 'Vos autres invitations en attente seront refusées.',
    });
    if (!ok) return;
    await this.ui.busy(
      async () => {
        const team = await this.repo.get(eid, inv.teamId);
        await this.repo.accept(eid, edition, inv, team, me, this.receivedPending());
      },
      { success: `Bienvenue dans l’équipe « ${inv.teamName} » !` },
    );
  }

  protected async decline(inv: Invitation): Promise<void> {
    await this.ui.busy(() => this.repo.decline(this.context().eid, inv));
  }

  protected async leave(): Promise<void> {
    const team = this.team();
    if (!team) return;
    const last = team.memberEmails.length <= 1;
    const ok = await this.ui.confirm({
      header: last ? 'Supprimer l’équipe ?' : 'Quitter l’équipe ?',
      message: last
        ? 'Vous êtes le dernier membre : l’équipe et ses invitations seront supprimées.'
        : 'Vous pourrez rejoindre ou créer une autre équipe.',
      confirmText: last ? 'Supprimer' : 'Quitter',
      destructive: true,
    });
    if (!ok) return;
    const { eid, me } = this.context();
    await this.ui.busy(() => this.repo.leave(eid, team, me, this.teamInvitations() ?? []));
  }

  protected editSheet(): void {
    const s = this.team()?.sheet;
    this.draft.set({
      title: s?.title ?? '',
      need: s?.need ?? '',
      solution: s?.solution ?? '',
      moodleUrl: s?.moodleUrl ?? '',
    });
  }

  protected async saveSheet(): Promise<void> {
    const team = this.team();
    const d = this.draft();
    if (!team || !d) return;
    const done = await this.ui.busy(() => this.repo.saveSheet(this.context().eid, team.id, d).then(() => true), {
      success: 'Fiche enregistrée.',
    });
    if (done) this.draft.set(null);
  }
}
