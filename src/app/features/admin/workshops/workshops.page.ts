import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { WORKSHOP_TYPES, type ActivityType } from '../../../core/data/agenda.service';
import { EditionData, live } from '../../../core/data/edition-data.service';
import { ScheduleRepository } from '../../../core/data/schedule.repository';
import { AUDIENCE_LABELS, WORKSHOP_KIND_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { expectedStudents, workshopRecipients } from '../../../domain/audience';
import {
  WORKSHOP_KINDS,
  type Audience,
  type AudienceType,
  type Workshop,
  type WorkshopKind,
} from '../../../domain/models';
import { clock } from '../../../shared/clock';
import { DS } from '../../../shared/ds';
import { formatDate, fromLocalInput, groupByDay, toLocalInput } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';

interface WorkshopForm {
  title: string;
  description: string;
  kind: WorkshopKind;
  start: string;
  end: string;
  room: string;
  audienceType: AudienceType;
  programs: string[];
  teamIds: string[];
  trackAttendance: boolean;
}

const AUDIENCE_TYPES: readonly AudienceType[] = ['all', 'programs', 'teams', 'staff'];

@Component({
  selector: 'app-workshops-admin',
  imports: [...DS, FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <app-plus-back />
        <ion-title>Ateliers et planning</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        <p class="ds-lead" [class.is-loading]="workshops() === undefined">
          {{ counts().upcoming | counted: 'activité à venir' : 'activités à venir' }}
        </p>
        <div class="ds-seg" role="tablist" aria-label="Période">
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="range() === 'upcoming'"
            (click)="range.set('upcoming')"
          >
            À venir · {{ counts().upcoming }}
          </button>
          <button type="button" role="tab" [attr.aria-selected]="range() === 'past'" (click)="range.set('past')">
            Passés · {{ counts().past }}
          </button>
        </div>

        @if (workshops() === undefined) {
          <ion-skeleton-text animated style="height: 160px; border-radius: 18px" />
        } @else if (days().length === 0) {
          <div class="ds-card ds-empty">
            <div class="ds-empty__ill"><ion-icon name="calendar-outline" aria-hidden="true" /></div>
            <h3>{{ range() === 'upcoming' ? 'Aucune activité à venir' : 'Aucune activité passée' }}</h3>
            @if (range() === 'upcoming' && !session.readOnly()) {
              <p>Ajoutez le lancement, les ateliers et les jurys de l’édition.</p>
            }
          </div>
        }
        @for (day of days(); track day.day.getTime()) {
          <h2 class="ds-sec ds-sec--day">
            {{ day.day | frDate: 'day' }} <span>{{ day.items.length }}</span>
          </h2>
          <ul class="ds-list">
            @for (w of day.items; track w.id) {
              <li class="ds-ev-wrap">
                <button type="button" class="ds-ev" [attr.data-type]="typeOf(w)" (click)="openEdit(w)">
                  <span class="ds-ev__bar" aria-hidden="true"></span>
                  <span class="ds-ev__time"
                    >{{ w.start | frDate: 'time' }}<small>{{ w.end | frDate: 'time' }}</small></span
                  >
                  <span class="ds-ev__main">
                    <span class="ds-row__title">{{ w.title }}</span>
                    <span class="ds-row__sub"
                      >{{ w.room || 'Salle à confirmer' }} · {{ audienceText(w.audience) }}</span
                    >
                    <app-type [type]="typeOf(w)" [label]="kindLabels[w.kind]" />
                  </span>
                </button>
                @if (w.trackAttendance) {
                  <a class="ds-ev__action" [routerLink]="['/app/admin/attendance', 'workshop', w.id]">
                    <ion-icon name="checkmark-circle-outline" aria-hidden="true" />Présences
                  </a>
                }
              </li>
            }
          </ul>
        }
        <div class="ds-fab-space"></div>
      </div>

      @if (!session.readOnly()) {
        <ion-fab slot="fixed" vertical="bottom" horizontal="end">
          <button type="button" class="ds-fab" (click)="openNew()">
            <ion-icon name="add-outline" aria-hidden="true" />Activité
          </button>
        </ion-fab>
      }

      <ion-modal aria-label="Fiche de l’activité" [isOpen]="!!form()" (didDismiss)="close()" class="modal-wide">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-buttons slot="start"><ion-button (click)="close()">Annuler</ion-button></ion-buttons>
              <ion-title>{{ editing() ? kindLabels[form()?.kind ?? 'workshop'] : 'Nouvelle activité' }}</ion-title>
              @if (editing() && !session.readOnly()) {
                <ion-buttons slot="end">
                  <ion-button (click)="openFormMenu()" aria-label="Dupliquer ou supprimer"
                    ><ion-icon slot="icon-only" name="ellipsis-horizontal"
                  /></ion-button>
                </ion-buttons>
              }
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            @if (form(); as f) {
              <div class="stack" (ionInput)="touch()" (ionChange)="touch()">
                <ion-input
                  fill="outline"
                  label="Titre"
                  labelPlacement="stacked"
                  [(ngModel)]="f.title"
                  [maxlength]="140"
                />
                <span class="ds-label">Type</span>
                <div class="ds-chips ds-chips--wrap" role="radiogroup" aria-label="Type">
                  @for (k of kinds; track k) {
                    <button
                      type="button"
                      role="radio"
                      class="ds-chip"
                      [attr.aria-checked]="f.kind === k"
                      [attr.aria-pressed]="f.kind === k"
                      (click)="f.kind = k; touch()"
                    >
                      {{ kindLabels[k] }}
                    </button>
                  }
                </div>
                <div class="ds-two ds-two--stack">
                  <ion-input
                    fill="outline"
                    label="Début"
                    labelPlacement="stacked"
                    type="datetime-local"
                    [(ngModel)]="f.start"
                    (ionChange)="shiftEnd(f)"
                  />
                  <ion-input
                    fill="outline"
                    label="Fin"
                    labelPlacement="stacked"
                    type="datetime-local"
                    [(ngModel)]="f.end"
                  />
                </div>
                <ion-input fill="outline" label="Salle ou lieu" labelPlacement="stacked" [(ngModel)]="f.room" />
                <span class="ds-label">Public</span>
                <div class="ds-chips ds-chips--wrap" role="radiogroup" aria-label="Public">
                  @for (a of audienceTypes; track a) {
                    <button
                      type="button"
                      role="radio"
                      class="ds-chip"
                      [attr.aria-checked]="f.audienceType === a"
                      [attr.aria-pressed]="f.audienceType === a"
                      (click)="f.audienceType = a; touch()"
                    >
                      {{ audienceShort[a] }}
                    </button>
                  }
                </div>
                @if (f.audienceType === 'programs') {
                  <div class="ds-chips ds-chips--wrap" role="group" aria-label="Formations">
                    @for (p of programs(); track p.id) {
                      <button
                        type="button"
                        class="ds-chip"
                        [attr.aria-pressed]="f.programs.includes(p.id)"
                        [title]="p.label"
                        (click)="toggleIn(f, 'programs', p.id)"
                      >
                        {{ p.id }}
                      </button>
                    }
                  </div>
                }
                @if (f.audienceType === 'teams') {
                  <div class="ds-chips ds-chips--wrap" role="group" aria-label="Équipes">
                    @for (t of sortedTeams(); track t.id) {
                      <button
                        type="button"
                        class="ds-chip"
                        [attr.aria-pressed]="f.teamIds.includes(t.id)"
                        (click)="toggleIn(f, 'teamIds', t.id)"
                      >
                        {{ t.name }}
                      </button>
                    }
                  </div>
                }
                <ion-textarea
                  fill="outline"
                  label="Description"
                  labelPlacement="stacked"
                  [autoGrow]="true"
                  [(ngModel)]="f.description"
                  [maxlength]="2000"
                />
                <ion-toggle [(ngModel)]="f.trackAttendance"
                  >Feuille de présence, remplie par la coordination</ion-toggle
                >
              </div>

              <p class="ds-note">
                <ion-icon name="notifications-outline" aria-hidden="true" />
                {{ expectedCount() | counted: 'étudiant attendu' : 'étudiants attendus' }}. Les personnes concernées
                sont notifiées d’une création, d’un changement d’horaire ou de salle, ou d’une suppression.
              </p>
              @if (problems().length > 0) {
                <ul class="ds-issues">
                  @for (p of problems(); track p) {
                    <li>{{ p }}</li>
                  }
                </ul>
              }
            }
          </ion-content>
          <ion-footer class="ds-footbar">
            <div class="ds-savebar">
              <span class="ds-savebar__text">{{
                problems().length ? problems().length + ' point(s) à corriger' : 'Prêt à enregistrer'
              }}</span>
              <ion-button (click)="save()" [disabled]="problems().length > 0 || session.readOnly()"
                >Enregistrer</ion-button
              >
            </div>
          </ion-footer>
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
})
export class WorkshopsAdminPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly repo = inject(ScheduleRepository);
  private readonly ui = inject(UiService);
  private readonly now = clock();

  protected readonly kinds = WORKSHOP_KINDS;
  protected readonly kindLabels = WORKSHOP_KIND_LABELS;
  protected readonly audienceTypes = AUDIENCE_TYPES;
  protected readonly audienceShort: Record<AudienceType, string> = {
    all: 'Tous',
    programs: 'Formations',
    teams: 'Équipes',
    staff: 'Équipe pédagogique',
  };

  protected typeOf(w: Workshop): ActivityType {
    return WORKSHOP_TYPES[w.kind];
  }

  protected toggleIn(f: WorkshopForm, key: 'programs' | 'teamIds', id: string): void {
    f[key] = f[key].includes(id) ? f[key].filter((x) => x !== id) : [...f[key], id];
    this.touch();
  }

  protected async openFormMenu(): Promise<void> {
    const f = this.form();
    const before = this.editing();
    if (!f || !before) return;
    const choice = await this.ui.menu({
      header: f.title,
      items: [
        { value: 'duplicate', label: 'Dupliquer', icon: 'layers-outline' },
        { value: 'delete', label: 'Supprimer', icon: 'trash-outline', destructive: true },
      ],
    });
    if (choice === 'duplicate') this.duplicate(f);
    else if (choice === 'delete') await this.remove(before);
  }

  protected readonly workshops = live(this.data.workshops$);
  private readonly roster = live(this.data.roster$);
  private readonly teams = live(this.data.teams$);

  protected readonly range = signal<'upcoming' | 'past'>('upcoming');
  protected readonly form = signal<WorkshopForm | null>(null);
  protected readonly editing = signal<Workshop | null>(null);
  private readonly formVersion = signal(0);

  protected readonly programs = computed(() => this.session.edition()?.programs ?? []);
  protected readonly sortedTeams = computed(() =>
    [...(this.teams() ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
  );
  private readonly teamNames = computed(() => new Map((this.teams() ?? []).map((t) => [t.id, t.name])));

  protected readonly counts = computed(() => {
    const now = this.now().getTime();
    const list = this.workshops() ?? [];
    const upcoming = list.filter((w) => w.end.getTime() >= now).length;
    return { upcoming, past: list.length - upcoming };
  });

  protected readonly days = computed(() => {
    const now = this.now().getTime();
    const upcoming = this.range() === 'upcoming';
    const list = (this.workshops() ?? [])
      .filter((w) => (upcoming ? w.end.getTime() >= now : w.end.getTime() < now))
      .sort((a, b) => a.start.getTime() - b.start.getTime());
    const days = groupByDay(list, (w) => w.start);
    return upcoming ? days : days.reverse();
  });

  protected audienceText(a: Audience): string {
    switch (a.type) {
      case 'programs':
        return a.programs.join(', ') || 'aucune formation';
      case 'teams': {
        const names = a.teamIds.map((id) => this.teamNames().get(id) ?? '?');
        return names.length > 3 ? `${names.length} équipes` : names.join(', ') || 'aucune équipe';
      }
      default:
        return AUDIENCE_LABELS[a.type];
    }
  }

  // ── Editor ─────────────────────────────────────────────────────────────

  protected openNew(): void {
    const start = new Date();
    start.setDate(start.getDate() + 1);
    start.setHours(9, 0, 0, 0);
    const end = new Date(start.getTime() + 2 * 3_600_000);
    this.editing.set(null);
    this.form.set({
      title: '',
      description: '',
      kind: 'workshop',
      start: toLocalInput(start),
      end: toLocalInput(end),
      room: '',
      audienceType: 'all',
      programs: [],
      teamIds: [],
      trackAttendance: true,
    });
  }

  protected openEdit(w: Workshop): void {
    this.editing.set(w);
    this.form.set({
      title: w.title,
      description: w.description,
      kind: w.kind,
      start: toLocalInput(w.start),
      end: toLocalInput(w.end),
      room: w.room,
      audienceType: w.audience.type,
      programs: [...w.audience.programs],
      teamIds: [...w.audience.teamIds],
      trackAttendance: w.trackAttendance,
    });
  }

  protected duplicate(f: WorkshopForm): void {
    this.editing.set(null);
    this.form.set({ ...f, title: `${f.title} (copie)`, programs: [...f.programs], teamIds: [...f.teamIds] });
  }

  protected close(): void {
    this.form.set(null);
    this.editing.set(null);
  }

  protected touch(): void {
    this.formVersion.update((v) => v + 1);
  }

  /** Keeps the duration when the start moves (same behaviour as calendar apps). */
  protected shiftEnd(f: WorkshopForm): void {
    const before = this.editing();
    const start = fromLocalInput(f.start);
    const end = fromLocalInput(f.end);
    if (!start || !end) return;
    const duration = before ? before.end.getTime() - before.start.getTime() : 2 * 3_600_000;
    if (end.getTime() <= start.getTime()) f.end = toLocalInput(new Date(start.getTime() + duration));
  }

  private audienceOf(f: WorkshopForm): Audience {
    return {
      type: f.audienceType,
      programs: f.audienceType === 'programs' ? f.programs : [],
      teamIds: f.audienceType === 'teams' ? f.teamIds : [],
    };
  }

  protected readonly expectedCount = computed(() => {
    this.formVersion();
    const f = this.form();
    return f ? expectedStudents(this.audienceOf(f), this.roster() ?? []).length : 0;
  });

  protected readonly problems = computed(() => {
    this.formVersion();
    const f = this.form();
    if (!f) return [];
    const out: string[] = [];
    const start = fromLocalInput(f.start);
    const end = fromLocalInput(f.end);
    if (!f.title.trim()) out.push('Le titre est obligatoire.');
    if (!start || !end) out.push('Début et fin sont obligatoires.');
    else if (end.getTime() <= start.getTime()) out.push('La fin doit suivre le début.');
    if (f.audienceType === 'programs' && f.programs.length === 0) out.push('Choisissez au moins une formation.');
    if (f.audienceType === 'teams' && f.teamIds.length === 0) out.push('Choisissez au moins une équipe.');
    return out;
  });

  protected async save(): Promise<void> {
    const f = this.form();
    const eid = this.session.editionId();
    const start = fromLocalInput(f?.start);
    const end = fromLocalInput(f?.end);
    if (!f || !eid || !start || !end || this.problems().length > 0) return;
    const before = this.editing();
    const audience = this.audienceOf(f);
    const workshop: Omit<Workshop, 'id'> & { id?: string } = {
      ...(before ? { id: before.id } : {}),
      title: f.title.trim(),
      description: f.description.trim(),
      kind: f.kind,
      start,
      end,
      room: f.room.trim(),
      audience,
      trackAttendance: f.trackAttendance,
    };
    // On an audience change, both the former and the new audiences hear about it.
    const roster = this.roster() ?? [];
    const teams = this.teams() ?? [];
    const recipients = new Set(workshopRecipients(audience, roster, teams));
    if (before) for (const email of workshopRecipients(before.audience, roster, teams)) recipients.add(email);
    if (start.getTime() < Date.now() && !before) {
      const ok = await this.ui.confirm({
        header: 'Atelier dans le passé',
        message: `Le début (${formatDate(start)}) est déjà passé. Enregistrer quand même ?`,
      });
      if (!ok) return;
    }
    const done = await this.ui.busy(
      () => this.repo.saveWorkshop(eid, workshop, [...recipients], before).then(() => true),
      {
        success: before ? 'Atelier mis à jour.' : 'Atelier créé.',
      },
    );
    if (done) this.close();
  }

  protected async remove(w: Workshop): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    const ok = await this.ui.confirm({
      header: `Supprimer « ${w.title} » ?`,
      message:
        'Les personnes concernées sont notifiées de l’annulation. La feuille de présence éventuelle est conservée.',
      confirmText: 'Supprimer',
      destructive: true,
    });
    if (!ok) return;
    const recipients = workshopRecipients(w.audience, this.roster() ?? [], this.teams() ?? []);
    const done = await this.ui.busy(() => this.repo.deleteWorkshop(eid, w, recipients).then(() => true), {
      success: 'Atelier supprimé.',
    });
    if (done) this.close();
  }
}
