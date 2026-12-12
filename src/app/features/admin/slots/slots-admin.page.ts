import { Component, computed, inject, signal } from '@angular/core';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import { ScheduleRepository } from '../../../core/data/schedule.repository';
import { ExportService, stamp } from '../../../core/export/export.service';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { fullName, type Booking, type Slot } from '../../../domain/models';
import { bookingWorkshopConflicts } from '../../../domain/overlap';
import { BookingActions } from '../../../shared/booking-actions.service';
import { clock } from '../../../shared/clock';
import { formatDate, groupByDay } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { SlotGeneratorComponent, type SlotBatch } from '../../../shared/slot-generator.component';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

type View = 'upcoming' | 'past' | 'experts' | 'issues';

interface ExpertRow {
  email: string;
  name: string;
  upcoming: number;
  booked: number;
  free: number;
  past: number;
}

@Component({
  selector: 'app-slots-admin',
  imports: [...IONIC, ...SHARED_PIPES, StatusBannerComponent, SlotGeneratorComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-menu-button /></ion-buttons>
        <ion-title>Créneaux experts</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="exportExcel()" title="Exporter en Excel"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
        </ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [value]="view()" (ionChange)="view.set($any($event.detail.value))">
          <ion-segment-button value="upcoming">À venir</ion-segment-button>
          <ion-segment-button value="past">Passés</ion-segment-button>
          <ion-segment-button value="experts">Par expert</ion-segment-button>
          <ion-segment-button value="issues"
            >À traiter ({{ conflicts().length + teamsWithoutMeeting().length }})</ion-segment-button
          >
        </ion-segment>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page stack">
        @if (session.edition(); as e) {
          <div class="panel row row--between">
            <ion-toggle
              [checked]="e.booking.enabled"
              [disabled]="session.readOnly()"
              (ionChange)="setBookingEnabled($event.detail.checked)"
            >
              Réservations ouvertes aux équipes
            </ion-toggle>
            <span class="small muted">
              Créneaux de {{ e.booking.slotMinutes }} min · réservation ≥ {{ e.booking.minLeadMinutes }} min avant ·
              {{
                e.booking.maxActivePerTeam === null
                  ? 'sans limite par équipe'
                  : e.booking.maxActivePerTeam + ' rendez-vous à venir max. par équipe'
              }}
              · <a routerLink="/app/admin/settings">modifier</a>
            </span>
          </div>
        }

        <div class="row">
          <ion-chip color="primary">{{ stats().upcoming }} créneau(x) à venir</ion-chip>
          <ion-chip color="success">{{ stats().booked }} réservé(s)</ion-chip>
          <ion-chip color="medium">{{ stats().free }} libre(s)</ion-chip>
          <ion-chip color="tertiary">{{ stats().teamsMet }}/{{ stats().teams }} équipes ont un rendez-vous</ion-chip>
        </div>

        @switch (view()) {
          @case ('experts') {
            @if (expertRows().length === 0) {
              <div class="empty">
                <ion-icon name="briefcase-outline" />Aucun expert TSP dans l’édition (rôle « Expert TSP » dans
                Personnes).
              </div>
            } @else {
              <div class="table-wrap">
                <table class="data">
                  <thead>
                    <tr>
                      <th>Expert</th>
                      <th class="num">À venir</th>
                      <th class="num">Réservés</th>
                      <th class="num">Libres</th>
                      <th class="num">Passés</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of expertRows(); track r.email) {
                      <tr
                        class="clickable"
                        tabindex="0"
                        (click)="focusExpert(r.email)"
                        (keydown.enter)="focusExpert(r.email)"
                      >
                        <td>
                          {{ r.name }}
                          <div class="small muted">{{ r.email }}</div>
                        </td>
                        <td class="num">{{ r.upcoming }}</td>
                        <td class="num">{{ r.booked }}</td>
                        <td class="num">{{ r.free }}</td>
                        <td class="num">{{ r.past }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
          @case ('issues') {
            <div class="section-title">Rendez-vous en conflit avec un atelier ({{ conflicts().length }})</div>
            @if (conflicts().length === 0) {
              <p class="muted small">Aucun conflit.</p>
            } @else {
              <ion-list lines="full" class="panel ion-no-padding">
                @for (c of conflicts(); track c.booking.slotId + c.workshop.id) {
                  <ion-item>
                    <ion-icon slot="start" name="warning-outline" color="warning" />
                    <ion-label class="ion-text-wrap">
                      <h3>{{ c.booking.teamName }} — {{ c.booking.start | frDate: 'range' : c.booking.end }}</h3>
                      <p>
                        Chevauche « {{ c.workshop.title }} » ({{ c.workshop.start | frDate: 'range' : c.workshop.end }})
                      </p>
                    </ion-label>
                    @if (!session.readOnly()) {
                      <ion-button slot="end" fill="clear" (click)="actions.move(c.booking, slots() ?? [])"
                        >Déplacer</ion-button
                      >
                    }
                  </ion-item>
                }
              </ion-list>
            }
            <div class="section-title">Équipes sans rendez-vous ({{ teamsWithoutMeeting().length }})</div>
            @if (teamsWithoutMeeting().length === 0) {
              <p class="muted small">Toutes les équipes ont au moins un rendez-vous.</p>
            } @else {
              <div class="row">
                @for (t of teamsWithoutMeeting(); track t.id) {
                  <ion-chip [routerLink]="['/app/admin/teams', t.id]">{{ t.name }}</ion-chip>
                }
              </div>
            }
          }
          @default {
            <div class="filters">
              <ion-select
                label="Expert"
                interface="popover"
                [value]="expertFilter()"
                (ionChange)="expertFilter.set($event.detail.value)"
              >
                <ion-select-option value="">Tous</ion-select-option>
                @for (x of experts(); track x.email) {
                  <ion-select-option [value]="x.email">{{ x.name }}</ion-select-option>
                }
              </ion-select>
              <ion-select
                label="État"
                interface="popover"
                [value]="stateFilter()"
                (ionChange)="stateFilter.set($event.detail.value)"
              >
                <ion-select-option value="all">Tous</ion-select-option>
                <ion-select-option value="booked">Réservés</ion-select-option>
                <ion-select-option value="free">Libres</ion-select-option>
              </ion-select>
            </div>

            @if (view() === 'upcoming' && !session.readOnly()) {
              @if (selectedExpert(); as x) {
                <app-slot-generator
                  [existing]="expertSlots(x.email)"
                  [defaultMinutes]="slotMinutes()"
                  (generate)="create(x, $event)"
                />
              } @else {
                <p class="small muted">Choisissez un expert pour lui ajouter des créneaux.</p>
              }
            }

            @if (slots() === undefined) {
              <ion-progress-bar type="indeterminate" />
            } @else if (days().length === 0) {
              <div class="empty"><ion-icon name="time-outline" />Aucun créneau.</div>
            }

            @for (day of days(); track day.day.getTime()) {
              <div>
                <div class="row row--between">
                  <div class="section-title">{{ day.day | frDate: 'day' }}</div>
                  @if (view() === 'upcoming' && freeIn(day.items).length > 1 && !session.readOnly()) {
                    <ion-button size="small" fill="clear" color="danger" (click)="actions.deleteFree(day.items)"
                      >Supprimer les libres</ion-button
                    >
                  }
                </div>
                <ion-list lines="full" class="panel ion-no-padding">
                  @for (slot of day.items; track slot.id) {
                    <ion-item>
                      <ion-label class="ion-text-wrap">
                        <h3>
                          {{ slot.start | frDate: 'time' }} – {{ slot.end | frDate: 'time' }} · {{ slot.expertName }}
                        </h3>
                        <p>{{ slot.location || 'Lieu à préciser' }}</p>
                        @if (bookingOf(slot); as b) {
                          <p>
                            <strong>{{ b.teamName }}</strong>{{ b.topic ? ' — ' + b.topic : '' }}
                          </p>
                        }
                      </ion-label>
                      @if (bookingOf(slot); as b) {
                        <ion-badge slot="end" color="success">Réservé</ion-badge>
                        @if (view() === 'past') {
                          <ion-button
                            slot="end"
                            fill="clear"
                            [routerLink]="['/app/admin/attendance', 'booking', b.slotId]"
                            title="Présence"
                          >
                            <ion-icon slot="icon-only" name="clipboard-outline" />
                          </ion-button>
                        } @else if (!session.readOnly()) {
                          <ion-button slot="end" fill="clear" (click)="actions.move(b, slots() ?? [])" title="Déplacer"
                            ><ion-icon slot="icon-only" name="swap-horizontal-outline"
                          /></ion-button>
                          <ion-button slot="end" fill="clear" color="danger" (click)="actions.cancel(b)" title="Annuler"
                            ><ion-icon slot="icon-only" name="close-circle-outline"
                          /></ion-button>
                        }
                      } @else if (view() === 'upcoming' && !session.readOnly()) {
                        <ion-button slot="end" fill="clear" (click)="bookFor(slot)" title="Réserver pour une équipe"
                          ><ion-icon slot="icon-only" name="people-outline"
                        /></ion-button>
                        <ion-button slot="end" fill="clear" (click)="actions.editLocation(slot)" title="Lieu"
                          ><ion-icon slot="icon-only" name="location-outline"
                        /></ion-button>
                        <ion-button
                          slot="end"
                          fill="clear"
                          color="danger"
                          (click)="actions.deleteFree([slot])"
                          title="Supprimer"
                          ><ion-icon slot="icon-only" name="trash-outline"
                        /></ion-button>
                      }
                    </ion-item>
                  }
                </ion-list>
              </div>
            }
          }
        }
      </div>
    </ion-content>
  `,
})
export class SlotsAdminPage {
  protected readonly session = inject(SessionService);
  protected readonly actions = inject(BookingActions);
  private readonly data = inject(EditionData);
  private readonly repo = inject(ScheduleRepository);
  private readonly editions = inject(EditionsRepository);
  private readonly exporter = inject(ExportService);
  private readonly ui = inject(UiService);
  private readonly now = clock();

  protected readonly view = signal<View>('upcoming');
  protected readonly expertFilter = signal('');
  protected readonly stateFilter = signal<'all' | 'booked' | 'free'>('all');

  protected readonly slots = live(this.data.slots$);
  private readonly bookings = live(this.data.bookings$);
  private readonly workshops = live(this.data.workshops$);
  private readonly teams = live(this.data.teams$);
  private readonly roster = live(this.data.roster$);

  protected readonly slotMinutes = computed(() => this.session.edition()?.booking.slotMinutes ?? 60);
  private readonly bookingBySlot = computed(() => new Map((this.bookings() ?? []).map((b) => [b.slotId, b])));

  /** Experts of the roster, plus anyone who still owns slots (role removed later). */
  protected readonly experts = computed(() => {
    const map = new Map<string, string>();
    for (const p of this.roster() ?? []) if (p.roles.includes('expert')) map.set(p.email, fullName(p));
    for (const s of this.slots() ?? []) if (!map.has(s.expertEmail)) map.set(s.expertEmail, s.expertName);
    return [...map.entries()].map(([email, name]) => ({ email, name })).sort((a, b) => a.name.localeCompare(b.name));
  });

  protected readonly selectedExpert = computed(
    () => this.experts().find((x) => x.email === this.expertFilter()) ?? null,
  );

  protected readonly stats = computed(() => {
    const now = this.now().getTime();
    const upcoming = (this.slots() ?? []).filter((s) => s.end.getTime() >= now);
    const booked = upcoming.filter((s) => s.booked).length;
    const teams = this.teams() ?? [];
    const met = new Set((this.bookings() ?? []).map((b) => b.teamId));
    return {
      upcoming: upcoming.length,
      booked,
      free: upcoming.length - booked,
      teams: teams.length,
      teamsMet: teams.filter((t) => met.has(t.id)).length,
    };
  });

  protected readonly expertRows = computed<ExpertRow[]>(() => {
    const now = this.now().getTime();
    const all = this.slots() ?? [];
    return this.experts().map((x) => {
      const mine = all.filter((s) => s.expertEmail === x.email);
      const upcoming = mine.filter((s) => s.end.getTime() >= now);
      const booked = upcoming.filter((s) => s.booked).length;
      return {
        ...x,
        upcoming: upcoming.length,
        booked,
        free: upcoming.length - booked,
        past: mine.length - upcoming.length,
      };
    });
  });

  protected readonly days = computed(() => {
    const now = this.now().getTime();
    const upcoming = this.view() !== 'past';
    const expert = this.expertFilter();
    const state = this.stateFilter();
    const list = (this.slots() ?? [])
      .filter((s) => (upcoming ? s.end.getTime() >= now : s.end.getTime() < now))
      .filter((s) => !expert || s.expertEmail === expert)
      .filter((s) => state === 'all' || (state === 'booked') === s.booked)
      .sort((a, b) => a.start.getTime() - b.start.getTime() || a.expertName.localeCompare(b.expertName));
    const days = groupByDay(list, (s) => s.start);
    return upcoming ? days : days.reverse();
  });

  protected readonly conflicts = computed(() => {
    const now = this.now().getTime();
    const teams = new Map((this.teams() ?? []).map((t) => [t.id, t]));
    const upcoming = (this.bookings() ?? []).filter((b) => b.end.getTime() >= now);
    return bookingWorkshopConflicts(upcoming, this.workshops() ?? [], teams);
  });

  protected readonly teamsWithoutMeeting = computed(() => {
    const met = new Set((this.bookings() ?? []).map((b) => b.teamId));
    return (this.teams() ?? [])
      .filter((t) => !met.has(t.id) && t.memberEmails.length > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  protected expertSlots(email: string): Slot[] {
    return (this.slots() ?? []).filter((s) => s.expertEmail === email);
  }

  protected bookingOf(slot: Slot): Booking | null {
    return slot.booked ? (this.bookingBySlot().get(slot.id) ?? null) : null;
  }

  protected freeIn(slots: readonly Slot[]): Slot[] {
    return slots.filter((s) => !s.booked);
  }

  protected focusExpert(email: string): void {
    this.expertFilter.set(email);
    this.view.set('upcoming');
  }

  protected async setBookingEnabled(enabled: boolean): Promise<void> {
    const e = this.session.edition();
    if (!e || e.booking.enabled === enabled) return;
    await this.ui.busy(() => this.editions.patch(e, { booking: { ...e.booking, enabled } }, 'edition.booking'), {
      success: enabled ? 'Réservations ouvertes.' : 'Réservations fermées.',
    });
  }

  protected async create(expert: { email: string; name: string }, batch: SlotBatch): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    await this.ui.busy(() => this.repo.createSlots(eid, expert, batch.intervals, batch.location), {
      success: `${batch.intervals.length} créneau(x) créé(s) pour ${expert.name}.`,
    });
  }

  /** Staff booking on behalf of a team (e.g. a team without a smartphone at hand). */
  protected async bookFor(slot: Slot): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    const teams = [...(this.teams() ?? [])]
      .filter((t) => t.memberEmails.length > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
    if (teams.length === 0) {
      void this.ui.toast('Aucune équipe avec des membres.', 'warning');
      return;
    }
    const teamId = await this.ui.choose({
      header: `Réserver ${formatDate(slot.start, 'time')} avec ${slot.expertName}`,
      choices: teams.map((t) => ({ value: t.id, label: t.name })),
    });
    const team = teams.find((t) => t.id === teamId);
    if (!team) return;
    const topic = await this.ui.prompt({ header: 'Sujet du rendez-vous', message: 'Facultatif.', multiline: true });
    if (topic === null) return;
    await this.ui.busy(() => this.repo.book(eid, slot.id, team, topic), {
      success: `Rendez-vous réservé pour ${team.name}.`,
    });
  }

  protected async exportExcel(): Promise<void> {
    const bookings = this.bookingBySlot();
    const rows = [...(this.slots() ?? [])]
      .sort((a, b) => a.start.getTime() - b.start.getTime())
      .map((s) => {
        const b = s.booked ? bookings.get(s.id) : undefined;
        return {
          Expert: s.expertName,
          'E-mail expert': s.expertEmail,
          Début: s.start,
          Fin: s.end,
          Lieu: s.location,
          Réservé: s.booked,
          Équipe: b?.teamName ?? '',
          Sujet: b?.topic ?? '',
          'Réservé par': b?.bookedByEmail ?? '',
        };
      });
    await this.ui.busy(() => this.exporter.excel(`creneaux-${stamp()}`, [{ name: 'Créneaux', rows }]));
  }
}
