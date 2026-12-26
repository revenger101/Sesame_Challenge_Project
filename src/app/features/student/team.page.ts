import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { catchError, of, switchMap } from 'rxjs';

import { EditionData, live } from '../../core/data/edition-data.service';
import { TeamsRepository } from '../../core/data/teams.repository';
import { compositionIssueLabel } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import { checkComposition, remainingCapacity } from '../../domain/composition';
import type { ColorName, Invitation, ProjectSheet } from '../../domain/models';
import { isValidEmail } from '../../domain/roster-import';
import { MeButtonComponent, TypeLabelComponent } from '../../shared/ds';
import { lowerDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

import { InvitationActions } from './invitation-actions';

type Tab = 'team' | 'sheet' | 'advice';
const TABS: readonly Tab[] = ['team', 'sheet', 'advice'];

const URL_RE = /^https?:\/\/\S+$/i;

/** Badge style of a deposit status colour chosen by the coordination. */
const BADGE: Record<ColorName, string> = {
  success: 'ds-badge--ok',
  warning: 'ds-badge--warn',
  danger: 'ds-badge--danger',
  primary: 'ds-badge--info',
  secondary: 'ds-badge--info',
  tertiary: 'ds-badge--info',
  medium: '',
};

@Component({
  selector: 'app-team',
  imports: [
    MeButtonComponent,
    TypeLabelComponent,
    FormsModule,
    ...IONIC,
    ...SHARED_PIPES,
    ...UI,
    StatusBannerComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Mon équipe</ion-title>
        <ion-buttons slot="end">
          @if (team() && canEditTeam()) {
            <ion-button (click)="openMenu()" aria-label="Plus d’actions sur l’équipe"
              ><ion-icon slot="icon-only" name="ellipsis-horizontal"
            /></ion-button>
          }
          <app-me-button />
        </ion-buttons>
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
                @if (team.sheet.title) {
                  <span class="ds-row__sub">{{ team.sheet.title }}</span>
                }
                <span class="ds-row__sub"
                  >Encadrant :
                  <strong>{{ team.supervisorName || team.supervisorEmail || 'pas encore affecté' }}</strong></span
                >
              </div>
            </div>
            <div class="ds-badges" style="margin-top: 14px">
              @if (report(); as r) {
                <span
                  class="ds-badge"
                  [class.ds-badge--ok]="r.compliant"
                  [class.ds-badge--warn]="!r.compliant && r.incompleteOnly"
                  [class.ds-badge--danger]="!r.compliant && !r.incompleteOnly"
                >
                  @if (r.compliant) {
                    <ion-icon name="checkmark" aria-hidden="true" />
                  }
                  {{ r.compliant ? 'Composition conforme' : r.incompleteOnly ? 'Équipe incomplète' : 'Non conforme' }}
                </span>
              }
              <span class="ds-badge" [class.ds-badge--ok]="sheetComplete()">
                @if (sheetComplete()) {
                  <ion-icon name="checkmark" aria-hidden="true" />
                }
                {{ sheetComplete() ? 'Fiche projet' : 'Fiche à compléter' }}
              </span>
              @if (depositStatus(); as status) {
                <span [class]="badgeClass(status.color)">Dépôt : {{ status.label }}</span>
              } @else if (!team.sheet.moodleUrl) {
                <span class="ds-badge">Dépôt Moodle à faire</span>
              }
            </div>
            @if (report(); as r) {
              @if (!r.compliant) {
                <ul class="ds-issues">
                  @for (issue of r.issues; track $index) {
                    <li>{{ issueLabel(issue) }}</li>
                  }
                </ul>
              }
            }
            @if (capacityText()) {
              <p class="ds-row__sub" style="margin: 10px 0 0">Places restantes : {{ capacityText() }}</p>
            }
          </section>

          <div class="ds-seg" role="tablist" aria-label="Sections de l’équipe" style="margin-top: 16px">
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'team'" (click)="tab.set('team')">
              Membres · {{ team.memberEmails.length }}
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
                  <li>
                    <button
                      type="button"
                      class="ds-row"
                      [attr.aria-expanded]="openMember() === m.email"
                      (click)="openMember.set(openMember() === m.email ? null : m.email)"
                    >
                      <app-avatar [name]="m | fullName" />
                      <span class="ds-row__main">
                        <span class="ds-row__title"
                          >{{ m | fullName }}
                          @if (m.email === session.email()) {
                            <span class="ds-muted">(vous)</span>
                          }
                        </span>
                        @if (openMember() === m.email) {
                          <span class="ds-row__sub break">{{ m.email }}</span>
                        }
                      </span>
                      <span class="ds-badge">{{ m.program || '—' }}</span>
                    </button>
                  </li>
                }
              </ul>

              @if (sentInvitations().length > 0) {
                <h2 class="ds-sec">Invitations envoyées</h2>
                <ul class="ds-list">
                  @for (inv of sentInvitations(); track inv.id) {
                    <li class="ds-row">
                      <span class="ds-row__icon ds-row__icon--warn"
                        ><ion-icon name="mail-outline" aria-hidden="true"
                      /></span>
                      <span class="ds-row__main">
                        <span class="ds-row__title break">{{ inv.toEmail }}</span>
                        <span class="ds-row__sub">Par {{ inv.fromName }} · {{ inv.createdAt | frDate: 'date' }}</span>
                      </span>
                      @if (inv.status === 'pending' && canEditTeam()) {
                        <ion-button fill="clear" color="danger" size="small" (click)="cancelInvitation(inv)"
                          >Annuler</ion-button
                        >
                      } @else {
                        <span class="ds-badge" [class.ds-badge--warn]="inv.status === 'pending'">{{
                          inv.status | label: 'invitationStatus'
                        }}</span>
                      }
                    </li>
                  }
                </ul>
              }

              @if (!canEditTeam()) {
                <p class="ds-note">
                  <ion-icon name="lock-closed-outline" aria-hidden="true" />
                  Les inscriptions sont closes : seule la coordination peut modifier l’équipe.
                </p>
              } @else {
                <div class="ds-fab-space"></div>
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
                  @if (depositStatus(); as status) {
                    <span [class]="badgeClass(status.color)">{{ status.label }}</span>
                  } @else if (!team.sheet.moodleUrl) {
                    <span class="ds-badge ds-badge--warn">À déposer</span>
                  }
                </div>
              </div>
              <p class="ds-note">
                <ion-icon name="time-outline" aria-hidden="true" />
                @if (!session.sheetEditable()) {
                  La fiche n’est plus modifiable : la date limite est passée.
                } @else if (sheetDeadline()) {
                  Modifiable par tous les membres jusqu’au {{ lowerDay(sheetDeadline()!) }}.
                } @else {
                  Modifiable par tous les membres.
                }
              </p>
              @if (team.sheet.updatedAt) {
                <p class="ds-note" style="margin-top: 4px">
                  <ion-icon name="create-outline" aria-hidden="true" />
                  Modifiée le {{ team.sheet.updatedAt | frDate: 'date' }} par
                  {{ memberName(team.sheet.updatedByEmail) }}
                </p>
              }
              @if (session.sheetEditable() && !session.readOnly()) {
                <ion-button class="ds-block" fill="outline" expand="block" (click)="editSheet()">
                  <ion-icon slot="start" name="create-outline" />Modifier la fiche
                </ion-button>
              }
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
              <p class="ds-note">
                <ion-icon name="information-circle-outline" aria-hidden="true" />
                Les notes ne s’affichent pas ici : la coordination communique les résultats.
              </p>
            }
          }

          <ion-modal
            class="ds-sheet"
            [isOpen]="inviteOpen()"
            [initialBreakpoint]="1"
            [breakpoints]="[0, 1]"
            (didDismiss)="closeInvite()"
          >
            <ng-template>
              <form class="ds-sheet__body" (ngSubmit)="invite()">
                <h2>Inviter un membre</h2>
                <p>La personne accepte depuis son application. La composition est vérifiée à ce moment-là.</p>
                <ion-input
                  fill="outline"
                  label="Adresse e-mail SESAME"
                  labelPlacement="stacked"
                  type="email"
                  inputmode="email"
                  autocomplete="off"
                  name="inviteEmail"
                  placeholder="prenom.nom@sesame.com.tn"
                  errorText="Saisissez une adresse e-mail complète."
                  [class.ion-touched]="inviteTried()"
                  [class.ion-invalid]="inviteTried() && !inviteValid()"
                  [(ngModel)]="inviteEmail"
                />
                @if (capacityText()) {
                  <p class="ds-note" style="margin: 12px 2px 0">
                    <ion-icon name="people-outline" aria-hidden="true" />
                    Places restantes : {{ capacityText() }}
                  </p>
                }
                <ion-button class="ds-block" type="submit" expand="block">
                  <ion-icon slot="start" name="send-outline" />Envoyer l’invitation
                </ion-button>
              </form>
            </ng-template>
          </ion-modal>

          <ion-modal [isOpen]="!!draft()" (didDismiss)="draft.set(null)">
            <ng-template>
              <ion-header>
                <ion-toolbar>
                  <ion-buttons slot="start">
                    <ion-button (click)="draft.set(null)">Annuler</ion-button>
                  </ion-buttons>
                  <ion-title>Fiche projet</ion-title>
                </ion-toolbar>
              </ion-header>
              <ion-content>
                @if (draft(); as d) {
                  <form class="page page--narrow" (ngSubmit)="saveSheet()">
                    <div class="stack">
                      <ion-input
                        fill="outline"
                        label="Titre provisoire du projet"
                        labelPlacement="stacked"
                        name="title"
                        [maxlength]="120"
                        [(ngModel)]="d.title"
                      />
                      <ion-textarea
                        fill="outline"
                        label="Besoin identifié"
                        labelPlacement="stacked"
                        name="need"
                        [autoGrow]="true"
                        [rows]="3"
                        [maxlength]="2000"
                        [(ngModel)]="d.need"
                      />
                      <ion-textarea
                        fill="outline"
                        label="Solution envisagée"
                        labelPlacement="stacked"
                        name="solution"
                        [autoGrow]="true"
                        [rows]="3"
                        [maxlength]="2000"
                        [(ngModel)]="d.solution"
                      />
                      <ion-input
                        fill="outline"
                        label="Lien du dépôt Moodle"
                        labelPlacement="stacked"
                        type="url"
                        inputmode="url"
                        name="moodleUrl"
                        placeholder="https://…"
                        errorText="Le lien doit commencer par https://"
                        [class.ion-touched]="!!d.moodleUrl"
                        [class.ion-invalid]="!!d.moodleUrl && !urlOk(d.moodleUrl)"
                        [(ngModel)]="d.moodleUrl"
                      />
                    </div>
                    <div class="ds-savebar">
                      <span class="ds-savebar__text">Visible par toute l’équipe et l’encadrant.</span>
                      <ion-button type="submit" [disabled]="!!d.moodleUrl && !urlOk(d.moodleUrl)"
                        >Enregistrer</ion-button
                      >
                    </div>
                  </form>
                }
              </ion-content>
            </ng-template>
          </ion-modal>
        } @else {
          <!-- No team yet -->
          <div class="ds-empty">
            <div class="ds-empty__ill"><ion-icon name="people-outline" aria-hidden="true" /></div>
            <h3>Pas encore d’équipe</h3>
            @if (session.registrationOpen()) {
              <p>
                Acceptez une invitation ou créez votre équipe{{
                  deadline() ? ' avant le ' + lowerDay(deadline()!) : ''
                }}.
              </p>
            } @else {
              <p>
                Les inscriptions sont closes. La coordination affectera les étudiants sans équipe ; vous recevrez une
                notification.
              </p>
            }
          </div>

          @if (receivedPending().length > 0) {
            <h2 class="ds-sec">{{ receivedPending().length > 1 ? 'Invitations reçues' : 'Invitation reçue' }}</h2>
            <div class="stack">
              @for (inv of receivedPending(); track inv.id) {
                <div class="ds-card">
                  <div class="ds-row">
                    <app-avatar [team]="true" [name]="inv.teamName" />
                    <span class="ds-row__main">
                      <span class="ds-row__title">{{ inv.teamName }}</span>
                      <span class="ds-row__sub">{{ inv.fromName }} · {{ inv.createdAt | frDate: 'date' }}</span>
                    </span>
                  </div>
                  @if (session.registrationOpen()) {
                    <div class="ds-actions" style="padding: 0 16px 14px; margin: 0">
                      <ion-button fill="outline" color="medium" (click)="invitations.decline(inv)">Refuser</ion-button>
                      <ion-button (click)="invitations.accept(inv, receivedPending())">Accepter</ion-button>
                    </div>
                  }
                </div>
              }
            </div>
          }

          @if (session.registrationOpen()) {
            <h2 class="ds-sec">{{ receivedPending().length > 0 ? 'Ou créer une équipe' : 'Créer une équipe' }}</h2>
            <form class="ds-card ds-card--pad" (ngSubmit)="create()">
              <ion-input
                fill="outline"
                label="Nom de l’équipe"
                labelPlacement="stacked"
                name="teamName"
                placeholder="Ex. GreenLoop"
                errorText="Donnez un nom à l’équipe."
                [maxlength]="60"
                [class.ion-touched]="createTried()"
                [class.ion-invalid]="createTried() && !teamName().trim()"
                [(ngModel)]="teamName"
              />
              <ion-button class="ds-block" type="submit" expand="block" style="margin-top: 12px">
                <ion-icon slot="start" name="add-outline" />Créer l’équipe
              </ion-button>
              <p class="ds-row__sub" style="margin: 10px 0 0">Vous pourrez ensuite inviter vos camarades.</p>
            </form>
          }
        }
      </div>
      @if (team() && tab() === 'team' && canEditTeam()) {
        <ion-fab slot="fixed" vertical="bottom" horizontal="end">
          <button type="button" class="ds-fab" (click)="inviteOpen.set(true)">
            <ion-icon name="add-outline" aria-hidden="true" />Inviter
          </button>
        </ion-fab>
      }
    </ion-content>
  `,
})
export class TeamPage {
  protected readonly session = inject(SessionService);
  protected readonly invitations = inject(InvitationActions);
  private readonly data = inject(EditionData);
  private readonly repo = inject(TeamsRepository);
  private readonly ui = inject(UiService);

  protected readonly tab = signal<Tab>('team');
  protected readonly teamName = signal('');
  protected readonly createTried = signal(false);
  protected readonly inviteEmail = signal('');
  protected readonly inviteTried = signal(false);
  protected readonly inviteOpen = signal(false);
  protected readonly openMember = signal<string | null>(null);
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

  constructor() {
    // « Compléter » on Accueil opens the project sheet directly (?tab=sheet).
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        const tab = params.get('tab') as Tab | null;
        if (tab && TABS.includes(tab)) this.tab.set(tab);
      });
  }

  private readonly edition = this.session.edition;
  protected readonly deadline = computed(() => this.edition()?.dates.registrationDeadline ?? null);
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

  protected readonly sheetComplete = computed(() => {
    const s = this.team()?.sheet;
    return !!(s?.title && s.need && s.solution && s.moodleUrl);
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

  protected readonly adviceList = computed(() =>
    [...(this.advice() ?? [])].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0)),
  );

  protected readonly sentInvitations = computed(() =>
    [...(this.teamInvitations() ?? [])]
      .filter((i) => i.status !== 'cancelled')
      .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)),
  );
  protected readonly receivedPending = computed(() => (this.received() ?? []).filter((i) => i.status === 'pending'));

  protected readonly inviteValid = computed(() => isValidEmail(this.inviteEmail().trim().toLowerCase()));

  protected issueLabel = compositionIssueLabel;
  protected lowerDay = lowerDay;
  protected urlOk = (url: string): boolean => URL_RE.test(url.trim());
  protected badgeClass = (color: ColorName): string => `ds-badge ${BADGE[color]}`;

  protected memberName(email: string | null | undefined): string {
    const m = email ? this.team()?.members[email] : undefined;
    return m ? `${m.firstName} ${m.lastName}` : (email ?? '');
  }

  private context() {
    const eid = this.session.editionId();
    const edition = this.edition();
    const me = this.session.me();
    if (!eid || !edition || !me) throw new Error('Session incomplète');
    return { eid, edition, me };
  }

  protected async create(): Promise<void> {
    this.createTried.set(true);
    if (!this.teamName().trim()) return;
    const { eid, edition, me } = this.context();
    const ok = await this.ui.busy(() => this.repo.createTeam(eid, edition, this.teamName(), me), {
      success: 'Équipe créée. Invitez maintenant vos camarades.',
    });
    if (ok) {
      this.teamName.set('');
      this.createTried.set(false);
    }
  }

  protected async openMenu(): Promise<void> {
    const team = this.team();
    if (!team) return;
    const last = team.memberEmails.length <= 1;
    const choice = await this.ui.menu({
      header: team.name,
      items: [
        { value: 'rename', label: 'Renommer l’équipe', icon: 'create-outline' },
        {
          value: 'leave',
          label: last ? 'Supprimer l’équipe' : 'Quitter l’équipe',
          icon: 'exit-outline',
          destructive: true,
        },
      ],
    });
    if (choice === 'rename') await this.rename();
    if (choice === 'leave') await this.leave();
  }

  private async rename(): Promise<void> {
    const team = this.team();
    if (!team) return;
    const name = await this.ui.prompt({ header: 'Renommer l’équipe', value: team.name, required: true });
    if (name && name !== team.name)
      await this.ui.busy(() => this.repo.rename(this.context().eid, team.id, name.slice(0, 60)));
  }

  protected closeInvite(): void {
    this.inviteOpen.set(false);
    this.inviteTried.set(false);
  }

  protected async invite(): Promise<void> {
    const team = this.team();
    if (!team) return;
    this.inviteTried.set(true);
    if (!this.inviteValid()) return;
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
    if (done) {
      this.inviteEmail.set('');
      this.closeInvite();
    }
  }

  protected async cancelInvitation(inv: Invitation): Promise<void> {
    await this.ui.busy(() => this.repo.cancelInvitation(this.context().eid, inv));
  }

  /** The confirmation says what leaving does to the team's composition. */
  private async leave(): Promise<void> {
    const team = this.team();
    const edition = this.edition();
    if (!team || !edition) return;
    const last = team.memberEmails.length <= 1;
    let message = 'Vous êtes le dernier membre : l’équipe et ses invitations seront supprimées.';
    if (!last) {
      const others = Object.entries(team.members)
        .filter(([email]) => email !== this.session.email())
        .map(([, m]) => m);
      const after = checkComposition(others, edition.teamRules);
      const issue =
        !after.compliant && after.issues[0] ? ` (${compositionIssueLabel(after.issues[0]).toLowerCase()})` : '';
      const until = this.deadline() ? ` jusqu’au ${lowerDay(this.deadline()!)}` : '';
      message =
        `L’équipe passera à ${others.length} membre${others.length > 1 ? 's' : ''}${issue}. ` +
        `Vous pourrez rejoindre ou créer une autre équipe${until}.`;
    }
    const ok = await this.ui.confirm({
      header: last ? 'Supprimer l’équipe ?' : `Quitter « ${team.name} » ?`,
      message,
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
