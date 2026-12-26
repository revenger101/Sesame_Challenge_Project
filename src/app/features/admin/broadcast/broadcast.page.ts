import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { fullName, type RosterEntry } from '../../../domain/models';
import { counted } from '../../../domain/plural';
import { MeButtonComponent } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

type Group = 'students' | 'studentsNoTeam' | 'notActivated' | 'supervisors' | 'evaluators' | 'experts' | 'coordinators';

const GROUPS: readonly { id: Group; label: string }[] = [
  { id: 'students', label: 'Étudiants' },
  { id: 'studentsNoTeam', label: 'Étudiants sans équipe' },
  { id: 'notActivated', label: 'Personnes sans compte activé' },
  { id: 'supervisors', label: 'Encadrants' },
  { id: 'evaluators', label: 'Évaluateurs' },
  { id: 'experts', label: 'Experts TSP' },
  { id: 'coordinators', label: 'Coordinateurs' },
];

const LINKS: readonly { value: string; label: string }[] = [
  { value: '', label: 'Aucun lien' },
  { value: '/app/home', label: 'Accueil' },
  { value: '/app/team', label: 'Mon équipe' },
  { value: '/app/slots', label: 'Rendez-vous experts' },
  { value: '/app/calendar', label: 'Calendrier' },
  { value: '/app/evaluations', label: 'Mes évaluations' },
  { value: '/auth/register', label: 'Création de compte' },
];

@Component({
  selector: 'app-broadcast',
  imports: [MeButtonComponent, FormsModule, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Diffusion</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow stack">
        <div class="panel">
          <div class="section-title">Destinataires</div>
          <div class="check-grid">
            @for (g of groups; track g.id) {
              <ion-item>
                <ion-checkbox [checked]="selected().has(g.id)" (ionChange)="toggle(g.id, $event.detail.checked)">
                  {{ g.label }} <span class="soft">({{ groupCounts()[g.id] }})</span>
                </ion-checkbox>
              </ion-item>
            }
          </div>
          @if (studentGroupSelected()) {
            <div class="grid fields-gap">
              <ion-select
                fill="outline"
                label="Formations"
                labelPlacement="stacked"
                placeholder="Toutes les formations"
                [multiple]="true"
                [value]="programs()"
                (ionChange)="programs.set($event.detail.value ?? [])"
              >
                @for (p of editionPrograms(); track p.id) {
                  <ion-select-option [value]="p.id">{{ p.id }}</ion-select-option>
                }
              </ion-select>
              <ion-select
                fill="outline"
                label="Équipes"
                labelPlacement="stacked"
                placeholder="Toutes les équipes"
                [multiple]="true"
                [value]="teamIds()"
                (ionChange)="teamIds.set($event.detail.value ?? [])"
              >
                @for (t of sortedTeams(); track t.id) {
                  <ion-select-option [value]="t.id">{{ t.name }}</ion-select-option>
                }
              </ion-select>
            </div>
          }
          <div class="recipients">
            <span
              ><strong>{{ recipients().length | counted: 'destinataire' }}</strong
              ><span class="soft"> · vous ne recevez pas vos propres envois</span></span
            >
            @if (recipients().length > 0) {
              <ion-button size="small" fill="clear" (click)="showRecipients.set(!showRecipients())">{{
                showRecipients() ? 'Masquer la liste' : 'Voir la liste'
              }}</ion-button>
            }
          </div>
          @if (showRecipients()) {
            <p class="hint">{{ recipientNames() }}</p>
          }
        </div>

        <div class="panel">
          <div class="section-title">Message</div>
          <div class="form-grid">
            <ion-item class="span"
              ><ion-input label="Titre" labelPlacement="stacked" [maxlength]="140" [counter]="true" [(ngModel)]="title"
            /></ion-item>
            <ion-item class="span">
              <ion-textarea
                label="Texte"
                labelPlacement="stacked"
                [autoGrow]="true"
                [maxlength]="1000"
                [counter]="true"
                [(ngModel)]="body"
              />
            </ion-item>
            <ion-item class="span">
              <ion-select
                label="Lien ouvert au toucher"
                labelPlacement="stacked"
                interface="popover"
                [(ngModel)]="link"
              >
                @for (l of links; track l.value) {
                  <ion-select-option [value]="l.value">{{ l.label }}</ion-select-option>
                }
              </ion-select>
            </ion-item>
          </div>
          <p class="hint">
            Le message apparaît dans les notifications de l’app ; il est aussi envoyé en notification push et par e-mail
            par la tâche planifiée (quelques minutes).
          </p>
          <div class="form-actions">
            <ion-button (click)="send()" [disabled]="!canSend() || session.readOnly()"
              ><ion-icon slot="start" name="send-outline" />Envoyer</ion-button
            >
          </div>
        </div>
      </div>
    </ion-content>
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

  protected readonly selected = signal<ReadonlySet<Group>>(new Set(['students']));
  protected readonly programs = signal<string[]>([]);
  protected readonly teamIds = signal<string[]>([]);
  protected readonly showRecipients = signal(false);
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
