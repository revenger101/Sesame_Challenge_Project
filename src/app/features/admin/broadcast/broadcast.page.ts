import { Component, computed, inject, signal, type WritableSignal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { fullName, type RosterEntry } from '../../../domain/models';
import { counted } from '../../../domain/plural';
import { DS } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

type Group = 'students' | 'studentsNoTeam' | 'notActivated' | 'supervisors' | 'evaluators' | 'experts' | 'coordinators';

const GROUPS: readonly { id: Group; label: string; short: string }[] = [
  { id: 'students', label: 'Étudiants', short: 'Étudiants' },
  { id: 'studentsNoTeam', label: 'Étudiants sans équipe', short: 'Sans équipe' },
  { id: 'notActivated', label: 'Personnes sans compte activé', short: 'Comptes non activés' },
  { id: 'supervisors', label: 'Encadrants', short: 'Encadrants' },
  { id: 'evaluators', label: 'Évaluateurs', short: 'Évaluateurs' },
  { id: 'experts', label: 'Experts TSP', short: 'Experts' },
  { id: 'coordinators', label: 'Coordinateurs', short: 'Coordinateurs' },
];

const LINKS: readonly { value: string; label: string }[] = [
  { value: '', label: 'Aucun lien' },
  { value: '/app/home', label: 'Accueil' },
  { value: '/app/team', label: 'Mon équipe' },
  { value: '/app/slots', label: 'Rendez-vous experts' },
  { value: '/app/calendar', label: 'Agenda' },
  { value: '/app/evaluations', label: 'Mes évaluations' },
  { value: '/auth/register', label: 'Création de compte' },
];

@Component({
  selector: 'app-broadcast',
  imports: [...DS, FormsModule, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <app-plus-back />
        <ion-title>Diffusion</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        <p class="ds-lead">Notification dans l’application, sur le téléphone et par e-mail</p>

        <h2 class="ds-sec">À qui</h2>
        <div class="ds-chips ds-chips--wrap" role="group" aria-label="Destinataires">
          @for (g of groups; track g.id) {
            <button
              type="button"
              class="ds-chip"
              [attr.aria-pressed]="selected().has(g.id)"
              (click)="toggle(g.id, !selected().has(g.id))"
            >
              {{ g.short }} <span class="ds-chip__count">{{ groupCounts()[g.id] }}</span>
            </button>
          }
          @if (studentGroupSelected()) {
            <button
              type="button"
              class="ds-chip"
              [attr.aria-pressed]="programs().length + teamIds().length > 0"
              [attr.aria-expanded]="refine()"
              (click)="refine.set(!refine())"
            >
              <ion-icon name="options-outline" aria-hidden="true" />Affiner
            </button>
          }
        </div>
        @if (studentGroupSelected() && refine()) {
          <div class="ds-card ds-card--pad stack ds-block">
            <span class="ds-label">Formations</span>
            <div class="ds-chips ds-chips--wrap" role="group" aria-label="Formations">
              @for (p of editionPrograms(); track p.id) {
                <button
                  type="button"
                  class="ds-chip"
                  [attr.aria-pressed]="programs().includes(p.id)"
                  (click)="toggleList(programs, p.id)"
                >
                  {{ p.id }}
                </button>
              }
            </div>
            <span class="ds-label">Équipes</span>
            <div class="ds-chips ds-chips--wrap" role="group" aria-label="Équipes">
              @for (t of sortedTeams(); track t.id) {
                <button
                  type="button"
                  class="ds-chip"
                  [attr.aria-pressed]="teamIds().includes(t.id)"
                  (click)="toggleList(teamIds, t.id)"
                >
                  {{ t.name }}
                </button>
              }
            </div>
            <p class="ds-small ds-muted">Ne filtre que les étudiants : l’équipe pédagogique choisie reçoit toujours.</p>
          </div>
        }
        <p class="ds-small ds-muted ds-recipients">
          {{ recipients().length | counted: 'destinataire' }} · vous ne recevez pas vos propres envois
          @if (recipients().length > 0) {
            ·
            <button type="button" class="ds-link-btn ds-small" (click)="showRecipients.set(!showRecipients())">
              {{ showRecipients() ? 'masquer' : 'voir la liste' }}
            </button>
          }
        </p>
        @if (showRecipients()) {
          <p class="ds-small">{{ recipientNames() }}</p>
        }

        <h2 class="ds-sec">Message</h2>
        <div class="stack">
          <ion-input
            fill="outline"
            label="Titre"
            labelPlacement="stacked"
            [maxlength]="140"
            [counter]="true"
            [(ngModel)]="title"
          />
          <ion-textarea
            fill="outline"
            label="Message"
            labelPlacement="stacked"
            [autoGrow]="true"
            [maxlength]="1000"
            [counter]="true"
            [(ngModel)]="body"
          />
          <ion-select
            fill="outline"
            label="Ouvrir au toucher"
            labelPlacement="stacked"
            interface="popover"
            [(ngModel)]="link"
          >
            @for (l of links; track l.value) {
              <ion-select-option [value]="l.value">{{ l.label }}</ion-select-option>
            }
          </ion-select>
        </div>

        <h2 class="ds-sec">Aperçu</h2>
        <div class="ds-push" aria-label="Aperçu de la notification">
          <span class="ds-push__icon" aria-hidden="true"><ion-icon name="notifications-outline" /></span>
          <span class="ds-row__main">
            <span class="ds-push__app">Challenge · maintenant</span>
            <span class="ds-row__title">{{ title().trim() || 'Titre du message' }}</span>
            <span class="ds-row__sub ds-prewrap">{{ body().trim() || 'Le texte du message apparaît ici.' }}</span>
          </span>
        </div>
        <p class="ds-note">
          <ion-icon name="information-circle-outline" aria-hidden="true" />
          Visible tout de suite dans Messages ; la notification et l’e-mail partent en quelques minutes.
        </p>
      </div>
    </ion-content>

    <ion-footer class="ds-footbar">
      <div class="ds-savebar">
        <ion-button expand="block" class="ds-grow" (click)="send()" [disabled]="!canSend() || session.readOnly()">
          <ion-icon slot="start" name="send-outline" />Envoyer à {{ recipients().length | counted: 'personne' }}
        </ion-button>
      </div>
    </ion-footer>
  `,
})
export class BroadcastPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly editions = inject(EditionsRepository);
  private readonly ui = inject(UiService);

  protected readonly groups = GROUPS;
  protected readonly links = LINKS;

  private readonly roster = live(this.data.roster$);
  private readonly teams = live(this.data.teams$);

  /** `?to=notActivated` (from Pilotage) preselects that group. */
  private readonly preset = inject(ActivatedRoute).snapshot.queryParamMap.get('to');
  protected readonly selected = signal<ReadonlySet<Group>>(
    new Set([GROUPS.some((g) => g.id === this.preset) ? (this.preset as Group) : 'students']),
  );
  protected readonly programs = signal<string[]>([]);
  protected readonly teamIds = signal<string[]>([]);
  protected readonly showRecipients = signal(false);
  protected readonly refine = signal(false);
  protected readonly title = signal('');
  protected readonly body = signal('');
  protected readonly link = signal('');

  protected readonly editionPrograms = computed(() => this.session.edition()?.programs ?? []);
  protected readonly sortedTeams = computed(() =>
    [...(this.teams() ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
  );
  private readonly teamExists = computed(() => new Set((this.teams() ?? []).map((t) => t.id)));
  protected readonly studentGroupSelected = computed(
    () => this.selected().has('students') || this.selected().has('notActivated'),
  );

  private inGroup(p: RosterEntry, g: Group): boolean {
    const isStudent = p.roles.includes('student');
    switch (g) {
      case 'students':
        return isStudent;
      case 'studentsNoTeam':
        return isStudent && (!p.teamId || !this.teamExists().has(p.teamId));
      case 'notActivated':
        return !p.uid;
      case 'supervisors':
        return p.roles.includes('supervisor');
      case 'evaluators':
        return p.roles.includes('evaluator');
      case 'experts':
        return p.roles.includes('expert');
      case 'coordinators':
        return p.roles.includes('coordinator');
    }
  }

  /** Program and team filters narrow down students only; staff are never filtered out. */
  private passesStudentFilters(p: RosterEntry): boolean {
    if (!p.roles.includes('student')) return true;
    const programs = this.programs();
    const teams = this.teamIds();
    return (
      (programs.length === 0 || (!!p.program && programs.includes(p.program))) &&
      (teams.length === 0 || (!!p.teamId && teams.includes(p.teamId)))
    );
  }

  protected readonly groupCounts = computed(() => {
    const active = (this.roster() ?? []).filter((p) => p.active);
    return Object.fromEntries(GROUPS.map((g) => [g.id, active.filter((p) => this.inGroup(p, g.id)).length])) as Record<
      Group,
      number
    >;
  });

  private readonly recipientEntries = computed(() => {
    const me = this.session.email();
    const groups = [...this.selected()];
    return (this.roster() ?? [])
      .filter((p) => p.active && p.email !== me)
      .filter((p) => groups.some((g) => this.inGroup(p, g)))
      .filter((p) => this.passesStudentFilters(p))
      .sort((a, b) => a.lastName.localeCompare(b.lastName));
  });

  protected readonly recipients = computed(() => this.recipientEntries().map((p) => p.email));
  protected readonly recipientNames = computed(() =>
    this.recipientEntries()
      .map((p) => fullName(p) || p.email)
      .join(', '),
  );
  protected readonly canSend = computed(
    () => this.recipients().length > 0 && this.title().trim().length > 0 && this.body().trim().length > 0,
  );

  protected toggleList(list: WritableSignal<string[]>, id: string): void {
    list.update((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  }

  protected toggle(g: Group, on: boolean): void {
    this.selected.update((s) => {
      const next = new Set(s);
      if (on) next.add(g);
      else next.delete(g);
      return next;
    });
  }

  protected async send(): Promise<void> {
    const eid = this.session.editionId();
    if (!eid || !this.canSend()) return;
    const n = this.recipients().length;
    const ok = await this.ui.confirm({
      header: `Envoyer à ${counted(n, 'personne')} ?`,
      message: this.title().trim(),
      confirmText: 'Envoyer',
    });
    if (!ok) return;
    const done = await this.ui.busy(
      () =>
        this.editions
          .broadcast(eid, {
            toEmails: this.recipients(),
            title: this.title().trim(),
            body: this.body().trim(),
            kind: 'broadcast',
            link: this.link() || null,
          })
          .then(() => true),
      { success: 'Message envoyé.' },
    );
    if (done) {
      this.title.set('');
      this.body.set('');
    }
  }
}
