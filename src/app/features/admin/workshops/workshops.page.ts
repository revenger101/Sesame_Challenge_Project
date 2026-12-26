import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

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
import { MeButtonComponent } from '../../../shared/ds';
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
  imports: [MeButtonComponent, FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Ateliers et planning</ion-title>
        <ion-buttons slot="end">
          <ion-button
            class="act"
            color="primary"
            fill="solid"
            (click)="openNew()"
            [disabled]="session.readOnly()"
            title="Ajouter un atelier"
            aria-label="Ajouter un atelier"
            ><ion-icon slot="start" name="add-outline" /><span class="btn-label">Ajouter</span></ion-button
          >
        </ion-buttons>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [value]="range()" (ionChange)="range.set($any($event.detail.value))">
          <ion-segment-button value="upcoming">À venir ({{ counts().upcoming }})</ion-segment-button>
          <ion-segment-button value="past">Passés ({{ counts().past }})</ion-segment-button>
        </ion-segment>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow stack">
        @if (workshops() === undefined) {
          <ion-progress-bar type="indeterminate" />
        } @else if (days().length === 0) {
          <div class="empty">
            <ion-icon name="calendar-outline" />
            {{ range() === 'upcoming' ? 'Aucun atelier à venir.' : 'Aucun atelier passé.' }}
          </div>
        }

        @for (day of days(); track day.day.getTime()) {
          <div>
            <div class="section-title">{{ day.day | frDate: 'day' }}</div>
            <ion-list lines="full" class="panel ion-no-padding">
              @for (w of day.items; track w.id) {
                <ion-item class="row-opens">
                  <app-time-tile slot="start" [start]="w.start" [end]="w.end" />
                  <div class="item-flex">
                    <ion-label class="ion-text-wrap">
                      <h3>
                        <button type="button" class="row-open" (click)="openEdit(w)">{{ w.title }}</button>
                      </h3>
                      <p>{{ w.room || 'Salle à confirmer' }} · {{ audienceText(w.audience) }}</p>
                      @if (w.description) {
                        <p class="row-text">{{ w.description }}</p>
                      }
                    </ion-label>
                    <div class="item-flex__side">
                      <ion-badge color="primary">{{ w.kind | label: 'workshopKind' }}</ion-badge>
                      @if (w.trackAttendance) {
                        <ion-button
                          class="icon-btn"
                          fill="clear"
                          [routerLink]="['/app/admin/attendance', 'workshop', w.id]"
                          title="Feuille de présence"
                          aria-label="Feuille de présence"
                        >
                          <ion-icon slot="icon-only" name="clipboard-outline" />
                        </ion-button>
                      }
                    </div>
                  </div>
                </ion-item>
              }
            </ion-list>
          </div>
        }
      </div>

      <ion-modal aria-label="Fiche de l’atelier" [isOpen]="!!form()" (didDismiss)="close()" class="modal-wide">
        <ng-template>
          <ion-header>
            <ion-toolbar>
              <ion-title>{{ editing() ? 'Modifier l’atelier' : 'Nouvel atelier' }}</ion-title>
              <ion-buttons slot="end"><ion-button (click)="close()">Fermer</ion-button></ion-buttons>
            </ion-toolbar>
          </ion-header>
          <ion-content class="ion-padding">
            @if (form(); as f) {
              <div class="form-grid" (ionInput)="touch()" (ionChange)="touch()">
                <ion-item class="span"
                  ><ion-input label="Titre" labelPlacement="stacked" [(ngModel)]="f.title" [maxlength]="140"
                /></ion-item>
                <ion-item>
                  <ion-select label="Type" labelPlacement="stacked" interface="popover" [(ngModel)]="f.kind">
                    @for (k of kinds; track k) {
                      <ion-select-option [value]="k">{{ kindLabels[k] }}</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
                <ion-item><ion-input label="Salle / lieu" labelPlacement="stacked" [(ngModel)]="f.room" /></ion-item>
                <ion-item
                  ><ion-input
                    label="Début"
                    labelPlacement="stacked"
                    type="datetime-local"
                    [(ngModel)]="f.start"
                    (ionChange)="shiftEnd(f)"
                /></ion-item>
                <ion-item
                  ><ion-input label="Fin" labelPlacement="stacked" type="datetime-local" [(ngModel)]="f.end"
                /></ion-item>
                <ion-item class="span">
                  <ion-textarea
                    label="Description"
                    labelPlacement="stacked"
                    [autoGrow]="true"
                    [(ngModel)]="f.description"
                    [maxlength]="2000"
                  />
                </ion-item>
                <ion-item class="span">
                  <ion-select label="Public" labelPlacement="stacked" interface="popover" [(ngModel)]="f.audienceType">
                    @for (a of audienceTypes; track a) {
                      <ion-select-option [value]="a">{{ audienceLabels[a] }}</ion-select-option>
                    }
                  </ion-select>
                </ion-item>
                @if (f.audienceType === 'programs') {
                  <ion-item class="span">
                    <ion-select label="Formations" labelPlacement="stacked" [multiple]="true" [(ngModel)]="f.programs">
                      @for (p of programs(); track p.id) {
                        <ion-select-option [value]="p.id">{{ p.id }} — {{ p.label }}</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                }
                @if (f.audienceType === 'teams') {
                  <ion-item class="span">
                    <ion-select label="Équipes" labelPlacement="stacked" [multiple]="true" [(ngModel)]="f.teamIds">
                      @for (t of sortedTeams(); track t.id) {
                        <ion-select-option [value]="t.id">{{ t.name }}</ion-select-option>
                      }
                    </ion-select>
                  </ion-item>
                }
                <ion-item class="field-toggle span">
                  <ion-toggle [(ngModel)]="f.trackAttendance">Feuille de présence</ion-toggle>
                </ion-item>
              </div>

              <p class="hint">
                {{ expectedCount() | counted: 'étudiant attendu' : 'étudiants attendus' }}. Toute création, modification
                d’horaire ou de salle, ou suppression notifie les personnes concernées.
              </p>
              @if (problems().length > 0) {
                <div class="callout callout--warning">
                  <strong>Avant d’enregistrer :</strong>
                  <ul>
                    @for (p of problems(); track p) {
                      <li>{{ p }}</li>
                    }
                  </ul>
                </div>
              }

              <div class="form-actions">
                @if (editing(); as before) {
                  <ion-button color="danger" fill="clear" (click)="remove(before)" [disabled]="session.readOnly()"
                    ><ion-icon slot="start" name="trash-outline" />Supprimer</ion-button
                  >
                  <ion-button fill="outline" (click)="duplicate(f)" [disabled]="session.readOnly()"
                    >Dupliquer</ion-button
                  >
                }
                <ion-button (click)="save()" [disabled]="problems().length > 0 || session.readOnly()"
                  >Enregistrer</ion-button
                >
              </div>
            }
          </ion-content>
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
  protected readonly audienceLabels = AUDIENCE_LABELS;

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
