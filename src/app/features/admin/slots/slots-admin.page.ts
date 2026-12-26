import { Component, computed, inject, signal } from '@angular/core';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { EditionsRepository } from '../../../core/data/editions.repository';
import { ScheduleRepository } from '../../../core/data/schedule.repository';
import { ExportService, stamp } from '../../../core/export/export.service';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { fullName, type Booking, type Slot } from '../../../domain/models';
import { bookingWorkshopConflicts } from '../../../domain/overlap';
import { counted } from '../../../domain/plural';
import { BookingActions } from '../../../shared/booking-actions.service';
import { clock } from '../../../shared/clock';
import { DS } from '../../../shared/ds';
import { formatDate, groupByDay } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { challengeDayChips, SlotGeneratorComponent, type SlotBatch } from '../../../shared/slot-generator.component';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';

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
  imports: [...DS, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent, SlotGeneratorComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <app-plus-back />
        <ion-title>Créneaux experts</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="exportExcel()" aria-label="Exporter les créneaux en Excel"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
          <app-me-button />
        </ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        <p class="ds-lead">
          {{ stats().teamsMet }} équipe{{ stats().teamsMet > 1 ? 's' : '' }} sur {{ stats().teams }}
          {{ stats().teamsMet > 1 ? 'ont' : 'a' }} un rendez-vous
        </p>

        @if (session.edition(); as e) {
          <div class="ds-list">
            <ion-toggle
              class="ds-row"
              justify="space-between"
              [checked]="e.booking.enabled"
              [disabled]="session.readOnly()"
              (ionChange)="setBookingEnabled($event.detail.checked)"
            >
              <span class="ds-row__title">Réservations {{ e.booking.enabled ? 'ouvertes' : 'fermées' }}</span>
              <span class="ds-row__sub">{{ rulesText() }}</span>
            </ion-toggle>
          </div>
        }

        <div class="ds-band ds-block">
          <div>
            <b>{{ stats().upcoming }}</b><span>à venir</span>
          </div>
          <div>
            <b>{{ stats().booked }}</b><span>{{ stats().booked > 1 ? 'réservés' : 'réservé' }}</span>
          </div>
          <div>
            <b>{{ stats().free }}</b><span>{{ stats().free > 1 ? 'libres' : 'libre' }}</span>
          </div>
        </div>

        <div class="ds-seg ds-seg--scroll" role="tablist" aria-label="Vue des créneaux">
          <button type="button" role="tab" [attr.aria-selected]="view() === 'upcoming'" (click)="view.set('upcoming')">
            À venir
          </button>
          <button type="button" role="tab" [attr.aria-selected]="view() === 'experts'" (click)="view.set('experts')">
            Par expert
          </button>
          <button type="button" role="tab" [attr.aria-selected]="view() === 'issues'" (click)="view.set('issues')">
            À traiter · {{ conflicts().length + teamsWithoutMeeting().length }}
          </button>
          <button type="button" role="tab" [attr.aria-selected]="view() === 'past'" (click)="view.set('past')">
            Passés
          </button>
        </div>

        @switch (view()) {
          @case ('experts') {
            @if (expertRows().length === 0) {
              <div class="ds-card ds-empty">
                <div class="ds-empty__ill"><ion-icon name="briefcase-outline" aria-hidden="true" /></div>
                <h3>Aucun expert TSP</h3>
                <p>Donnez le rôle « Expert TSP » dans Personnes.</p>
              </div>
            } @else {
              <ul class="ds-list">
                @for (r of expertRows(); track r.email) {
                  <li>
                    <button type="button" class="ds-row" (click)="focusExpert(r.email)">
                      <app-avatar [name]="r.name" />
                      <span class="ds-row__main">
                        <span class="ds-row__title">{{ r.name }}</span>
                        <span class="ds-row__sub"
                          >{{ r.upcoming }} à venir · {{ r.booked }} réservé{{ r.booked > 1 ? 's' : '' }} ·
                          {{ r.free }} libre{{ r.free > 1 ? 's' : '' }}</span
                        >
                      </span>
                      <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
                    </button>
                  </li>
                }
              </ul>
            }
          }
          @case ('issues') {
            <h2 class="ds-sec">Rendez-vous en conflit avec un atelier</h2>
            <ul class="ds-list">
              @for (c of conflicts(); track c.booking.slotId + c.workshop.id) {
                <li class="ds-row">
                  <span class="ds-row__icon ds-row__icon--warning"
                    ><ion-icon name="warning-outline" aria-hidden="true"
                  /></span>
                  <span class="ds-row__main">
                    <span class="ds-row__title">{{ c.booking.teamName }} · {{ c.booking.start | frDate }}</span>
                    <span class="ds-row__sub">Chevauche « {{ c.workshop.title }} »</span>
                  </span>
                  @if (!session.readOnly()) {
                    <button type="button" class="ds-link-btn" (click)="actions.move(c.booking, slots() ?? [])">
                      Déplacer
                    </button>
                  }
                </li>
              } @empty {
                <li class="ds-row"><span class="ds-row__sub">Aucun conflit.</span></li>
              }
            </ul>
            <h2 class="ds-sec">Équipes sans rendez-vous</h2>
            <ul class="ds-list">
              @for (t of teamsWithoutMeeting(); track t.id) {
                <li>
                  <a class="ds-row" [routerLink]="['/app/admin/teams', t.id]">
                    <app-avatar [name]="t.name" [team]="true" />
                    <span class="ds-row__main">
                      <span class="ds-row__title">{{ t.name }}</span>
                      <span class="ds-row__sub">{{ t.memberEmails.length | counted: 'membre' }}</span>
                    </span>
                    <ion-icon class="ds-row__end" name="chevron-forward-outline" aria-hidden="true" />
                  </a>
                </li>
              } @empty {
                <li class="ds-row"><span class="ds-row__sub">Toutes les équipes ont au moins un rendez-vous.</span></li>
              }
            </ul>
          }
          @default {
            <div class="ds-chips" role="group" aria-label="Filtrer les créneaux">
              <button
                type="button"
                class="ds-chip"
                [attr.aria-pressed]="!expertFilter() && stateFilter() === 'all'"
                (click)="expertFilter.set(''); stateFilter.set('all')"
              >
                Tous
              </button>
              @for (x of experts(); track x.email) {
                <button
                  type="button"
                  class="ds-chip"
                  [attr.aria-pressed]="expertFilter() === x.email"
                  [title]="x.name"
                  (click)="expertFilter.set(expertFilter() === x.email ? '' : x.email)"
                >
                  {{ firstName(x.name) }}
                </button>
              }
              <button
                type="button"
                class="ds-chip"
                [attr.aria-pressed]="stateFilter() === 'booked'"
                (click)="stateFilter.set(stateFilter() === 'booked' ? 'all' : 'booked')"
              >
                Réservés
              </button>
              <button
                type="button"
                class="ds-chip"
                [attr.aria-pressed]="stateFilter() === 'free'"
                (click)="stateFilter.set(stateFilter() === 'free' ? 'all' : 'free')"
              >
                Libres
              </button>
            </div>

            @if (slots() === undefined) {
              <ion-skeleton-text animated style="height: 160px; border-radius: 18px" />
            } @else if (days().length === 0) {
              <div class="ds-card ds-empty">
                <div class="ds-empty__ill"><ion-icon name="time-outline" aria-hidden="true" /></div>
                <h3>Aucun créneau</h3>
                <p>Les experts publient leurs créneaux ; vous pouvez aussi en ajouter pour eux.</p>
              </div>
            }

            @for (day of days(); track day.day.getTime()) {
              <div class="ds-sec ds-sec--split">
                <h2>
                  {{ day.day | frDate: 'day' }}
                  <span>{{ day.items.length | counted: 'créneau' : 'créneaux' }}</span>
                </h2>
                @if (view() === 'upcoming' && freeIn(day.items).length > 1 && !session.readOnly()) {
                  <button
                    type="button"
                    class="ds-link-btn ds-link-btn--danger"
                    (click)="actions.deleteFree(freeIn(day.items))"
                  >
                    Supprimer les libres
                  </button>
                }
              </div>
              <ul class="ds-list">
                @for (slot of day.items; track slot.id) {
                  @let b = bookingOf(slot);
                  <li>
                    <button
                      type="button"
                      class="ds-row ds-row--slot"
                      [class.ds-row--free]="!b"
                      (click)="selected.set(slot.id)"
                    >
                      <span class="ds-ev__time">
                        <strong>{{ slot.start | frDate: 'time' }}</strong>
                        <span>{{ slot.end | frDate: 'time' }}</span>
                      </span>
                      <span class="ds-row__main">
                        <span class="ds-row__title"
                          >{{ b ? b.teamName : 'Libre' }} · {{ firstName(slot.expertName) }}</span
                        >
                        <span class="ds-row__sub"
                          >{{ b?.topic ? b!.topic + ' · ' : '' }}{{ slot.location || 'Lieu à préciser' }}</span
                        >
                      </span>
                      <ion-icon class="ds-chev" name="chevron-forward-outline" aria-hidden="true" />
                    </button>
                  </li>
                }
              </ul>
            }
          }
        }
        <div class="ds-fab-space"></div>
      </div>

      @if (!session.readOnly() && experts().length > 0) {
        <ion-fab slot="fixed" vertical="bottom" horizontal="end">
          <button type="button" class="ds-fab" (click)="openAdd()">
            <ion-icon name="add-outline" aria-hidden="true" />Créneaux
          </button>
        </ion-fab>
      }

      <!-- One slot: what it is, what can be done -->
      <ion-modal
        class="ds-sheet"
        [isOpen]="!!selectedSlot()"
        [initialBreakpoint]="1"
        [breakpoints]="[0, 1]"
        (didDismiss)="selected.set(null)"
      >
        <ng-template>
          @if (selectedSlot(); as slot) {
            @let b = bookingOf(slot);
            @let over = slot.end.getTime() < now().getTime();
            <div class="ds-sheet__body">
              <span class="ds-label">{{ b ? 'Rendez-vous réservé' : 'Créneau libre' }} · {{ slot.expertName }}</span>
              <h2>{{ b ? b.teamName : 'Libre' }}</h2>
              <p>{{ slot.start | frDate: 'range' : slot.end }} · {{ slot.location || 'Lieu à préciser' }}</p>
              @if (b) {
                <div class="ds-list">
                  <dl class="ds-field">
                    <dt>Sujet</dt>
                    <dd>{{ b.topic || 'Non précisé' }}</dd>
                  </dl>
                  <dl class="ds-field">
                    <dt>Réservé par</dt>
                    <dd class="break">{{ b.bookedByEmail }}</dd>
                  </dl>
                </div>
              }
              @if (!session.readOnly()) {
                <div class="ds-actions-list">
                  @if (b && over) {
                    <a
                      class="ds-row"
                      [routerLink]="['/app/admin/attendance', 'booking', b.slotId]"
                      (click)="selected.set(null)"
                    >
                      <span class="ds-row__icon"><ion-icon name="checkmark-circle-outline" aria-hidden="true" /></span>
                      <span class="ds-row__title">Présence</span>
                    </a>
                  }
                  @if (!over) {
                    @if (b) {
                      <button type="button" class="ds-row" (click)="run('move', slot, b)">
                        <span class="ds-row__icon"><ion-icon name="swap-horizontal-outline" aria-hidden="true" /></span>
                        <span class="ds-row__title">Déplacer vers un autre créneau</span>
                      </button>
                    } @else {
                      <button type="button" class="ds-row" (click)="run('book', slot, b)">
                        <span class="ds-row__icon"><ion-icon name="people-outline" aria-hidden="true" /></span>
                        <span class="ds-row__title">Réserver pour une équipe</span>
                      </button>
                    }
                    <button type="button" class="ds-row" (click)="run('place', slot, b)">
                      <span class="ds-row__icon"><ion-icon name="location-outline" aria-hidden="true" /></span>
                      <span class="ds-row__title">Changer le lieu</span>
                    </button>
                    @if (b) {
                      <button type="button" class="ds-row ds-row--danger" (click)="run('cancel', slot, b)">
                        <span class="ds-row__icon"><ion-icon name="close-circle-outline" aria-hidden="true" /></span>
                        <span class="ds-row__title">Annuler le rendez-vous</span>
                      </button>
                    } @else {
                      <button type="button" class="ds-row ds-row--danger" (click)="run('delete', slot, b)">
                        <span class="ds-row__icon"><ion-icon name="trash-outline" aria-hidden="true" /></span>
                        <span class="ds-row__title">Supprimer le créneau</span>
                      </button>
                    }
                  }
                </div>
              }
            </div>
          }
        </ng-template>
      </ion-modal>

      <!-- Add slots for an expert -->
      <ion-modal
        class="ds-sheet"
        [isOpen]="addOpen()"
        [initialBreakpoint]="1"
        [breakpoints]="[0, 1]"
        (didDismiss)="addOpen.set(false)"
      >
        <ng-template>
          <div class="ds-sheet__body">
            <h2>Ajouter des créneaux</h2>
            <span class="ds-label">Expert</span>
            <div class="ds-chips ds-chips--wrap" role="radiogroup" aria-label="Expert">
              @for (x of experts(); track x.email) {
                <button
                  type="button"
                  role="radio"
                  class="ds-chip"
                  [attr.aria-checked]="addExpert() === x.email"
                  [attr.aria-pressed]="addExpert() === x.email"
                  (click)="addExpert.set(x.email)"
                >
                  {{ x.name }}
                </button>
              }
            </div>
            @if (addExpertEntry(); as x) {
              <app-slot-generator
                [bare]="true"
                [days]="challengeDays()"
                [showMinutes]="false"
                [existing]="expertSlots(x.email)"
                [defaultMinutes]="slotMinutes()"
                [defaultLocation]="lastLocation(x.email)"
                (generate)="create(x, $event)"
              />
            } @else {
              <p class="ds-small ds-muted">Choisissez l’expert.</p>
            }
          </div>
        </ng-template>
      </ion-modal>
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
  protected readonly now = clock();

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

  protected readonly selected = signal<string | null>(null);
  protected readonly selectedSlot = computed(() => (this.slots() ?? []).find((s) => s.id === this.selected()) ?? null);
  protected readonly addOpen = signal(false);
  protected readonly addExpert = signal('');
  protected readonly addExpertEntry = computed(() => this.experts().find((x) => x.email === this.addExpert()) ?? null);
  protected readonly challengeDays = computed(() => challengeDayChips(this.session.edition()?.dates, this.now()));

  /** « 60 min · 1 h avant · 2 par équipe »: the booking rules, detailed in Paramètres. */
  protected readonly rulesText = computed(() => {
    const b = this.session.edition()?.booking;
    if (!b) return '';
    const lead =
      b.minLeadMinutes >= 60 && b.minLeadMinutes % 60 === 0 ? `${b.minLeadMinutes / 60} h` : `${b.minLeadMinutes} min`;
    const limit = b.maxActivePerTeam === null ? 'sans limite par équipe' : `${b.maxActivePerTeam} par équipe`;
    return `${b.slotMinutes} min · ${lead} avant · ${limit}`;
  });

  protected firstName(name: string): string {
    return name.split(' ')[0] || name;
  }

  /** The place of the expert's last slot: most experts always use the same office. */
  protected lastLocation(email: string): string {
    const withPlace = this.expertSlots(email).filter((s) => s.location);
    const last = [...withPlace].sort(
      (a, b) => (b.createdAt?.getTime() ?? b.start.getTime()) - (a.createdAt?.getTime() ?? a.start.getTime()),
    )[0];
    return last?.location ?? '';
  }

  protected openAdd(): void {
    this.addExpert.set(this.expertFilter() || (this.experts().length === 1 ? this.experts()[0]!.email : ''));
    this.addOpen.set(true);
  }

  protected async run(
    action: 'move' | 'place' | 'cancel' | 'delete' | 'book',
    slot: Slot,
    b: Booking | null,
  ): Promise<void> {
    this.selected.set(null);
    if (action === 'move' && b) await this.actions.move(b, this.slots() ?? []);
    if (action === 'place') await this.actions.editLocation(slot);
    if (action === 'cancel' && b) await this.actions.cancel(b);
    if (action === 'delete') await this.actions.deleteFree([slot]);
    if (action === 'book') await this.bookFor(slot);
  }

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
    const done = await this.ui.busy(
      () => this.repo.createSlots(eid, expert, batch.intervals, batch.location).then(() => true),
      { success: `${counted(batch.intervals.length, 'créneau créé', 'créneaux créés')} pour ${expert.name}.` },
    );
    if (done) {
      this.addOpen.set(false);
      this.view.set('upcoming');
      this.expertFilter.set(expert.email);
    }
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
