import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';

import { EditionData, live } from '../../core/data/edition-data.service';
import { ScheduleRepository } from '../../core/data/schedule.repository';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import type { Booking, Slot } from '../../domain/models';
import { counted } from '../../domain/plural';
import { BookingActions } from '../../shared/booking-actions.service';
import { clock } from '../../shared/clock';
import { MeButtonComponent } from '../../shared/ds';
import { capitalize, dayKey, groupByDay, lowerDay, shortDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { SlotGeneratorComponent, type SlotBatch } from '../../shared/slot-generator.component';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

const PAST = 'past';
/** At most this many Challenge days are offered as chips when adding slots. */
const MAX_DAY_CHIPS = 14;

interface DayView {
  key: string;
  day: Date;
  title: string;
  /** Shown in the heading when every slot of the day is in the same place. */
  place: string;
  items: Slot[];
}

/**
 * The expert's slots, one day at a time. Every change goes through the slot's
 * sheet (move, change place, cancel, delete); adding is the floating button.
 */
@Component({
  selector: 'app-expert-slots',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent, SlotGeneratorComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Mes créneaux</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        @if (slots() === undefined) {
          <ion-skeleton-text animated style="height: 120px; border-radius: 18px" />
        } @else {
          <p class="ds-lead">{{ stats().booked | counted: 'réservé' }} · {{ stats().free | counted: 'libre' }}</p>

          @if (strip().length > 0 || pastCount() > 0) {
            <div class="ds-days" role="group" aria-label="Jour">
              @for (d of strip(); track d.key) {
                <button type="button" [attr.aria-pressed]="picked() === d.key" (click)="picked.set(d.key)">
                  {{ d.weekday }}<b>{{ d.date }}</b
                  >{{ d.count | counted: 'créneau' }}
                </button>
              }
              @if (pastCount() > 0) {
                <button type="button" [attr.aria-pressed]="picked() === past" (click)="picked.set(past)">
                  Passés<b>{{ pastCount() }}</b
                  >{{ pastCount() > 1 ? 'créneaux' : 'créneau' }}
                </button>
              }
            </div>
          }

          @if (shown().length === 0) {
            <div class="ds-card ds-empty">
              <div class="ds-empty__ill"><ion-icon name="time-outline" aria-hidden="true" /></div>
              <h3>Aucun créneau à venir</h3>
              <p>Ajoutez vos disponibilités : les équipes les réservent depuis leur application.</p>
              @if (!session.readOnly()) {
                <ion-button (click)="addOpen.set(true)"
                  ><ion-icon slot="start" name="add-outline" />Ajouter des créneaux</ion-button
                >
              }
            </div>
          }

          @for (day of shown(); track day.key) {
            <div class="ds-sec ds-sec--day ds-sec--split">
              <h2>
                {{ day.title }}
                @if (day.place) {
                  <span>{{ day.place }}</span>
                }
              </h2>
              @if (picked() !== past && freeIn(day.items).length > 1 && !session.readOnly()) {
                <button type="button" class="ds-link-btn ds-link-btn--danger" (click)="actions.deleteFree(day.items)">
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
                      @if (b) {
                        <span class="ds-row__title">{{ b.teamName }}</span>
                        <span class="ds-row__sub">{{ b.topic || 'Sujet non précisé' }}</span>
                      } @else {
                        <span class="ds-row__title">Libre</span>
                        <span class="ds-row__sub">{{ slot.location || 'Lieu à préciser' }}</span>
                      }
                    </span>
                    @if (b) {
                      <span class="ds-badge ds-badge--ok">Réservé</span>
                    }
                    <ion-icon class="ds-chev" name="chevron-forward-outline" aria-hidden="true" />
                  </button>
                </li>
              }
            </ul>
          }

          @if (shown().length > 0 && picked() !== past) {
            <p class="ds-note">
              <ion-icon name="information-circle-outline" aria-hidden="true" />
              Touchez un créneau pour le déplacer, changer le lieu ou l’annuler.
            </p>
          }
          <div class="ds-fab-space"></div>
        }

        <!-- Slot sheet: every action has a name -->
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
                <span class="ds-label">{{ b ? 'Rendez-vous réservé' : 'Créneau libre' }}</span>
                <h2>{{ b ? b.teamName : 'Libre' }}</h2>
                <p>
                  {{ slot.start | frDate: 'day' }} · {{ slot.start | frDate: 'time' }} –
                  {{ slot.end | frDate: 'time' }} · {{ slot.location || 'Lieu à préciser' }}
                </p>
                @if (b) {
                  <div class="ds-list" style="margin-top: 12px">
                    <dl class="ds-field">
                      <dt>Sujet</dt>
                      <dd>{{ b.topic || 'Non précisé' }}</dd>
                    </dl>
                    <dl class="ds-field">
                      <dt>Réservé par</dt>
                      <dd class="break">
                        {{ b.bookedByEmail
                        }}{{ b.teamEmails?.length ? ' · ' + (b.teamEmails!.length | counted: 'membre') : '' }}
                      </dd>
                    </dl>
                  </div>
                }
                @if (!over && !session.readOnly()) {
                  <div class="ds-actions-list">
                    @if (b) {
                      <button type="button" class="ds-row" (click)="run('move', slot, b)">
                        <span class="ds-row__icon"><ion-icon name="swap-horizontal-outline" aria-hidden="true" /></span>
                        <span class="ds-row__title">Déplacer vers un autre créneau</span>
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
                  </div>
                  @if (b) {
                    <p class="ds-note">
                      <ion-icon name="notifications-outline" aria-hidden="true" />
                      L’équipe est prévenue à chaque changement.
                    </p>
                  }
                }
              </div>
            }
          </ng-template>
        </ion-modal>

        <!-- Add slots -->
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
              <p>Durée fixée par la coordination : {{ slotMinutes() }} min.</p>
              <app-slot-generator
                [bare]="true"
                [days]="challengeDays()"
                [showMinutes]="false"
                [existing]="mySlots()"
                [defaultMinutes]="slotMinutes()"
                [defaultLocation]="lastLocation()"
                (generate)="create($event)"
              />
            </div>
          </ng-template>
        </ion-modal>
      </div>

      @if (!session.readOnly() && slots() !== undefined) {
        <ion-fab slot="fixed" vertical="bottom" horizontal="end">
          <button type="button" class="ds-fab" (click)="addOpen.set(true)">
            <ion-icon name="add-outline" aria-hidden="true" />Créneaux
          </button>
        </ion-fab>
      }
    </ion-content>
  `,
})
export class ExpertSlotsPage {
  protected readonly session = inject(SessionService);
  protected readonly actions = inject(BookingActions);
  private readonly data = inject(EditionData);
  private readonly repo = inject(ScheduleRepository);
  private readonly ui = inject(UiService);
  protected readonly now = clock();
  protected readonly past = PAST;

  protected readonly slots = live(this.data.slots$);
  private readonly bookings = live(this.data.expertBookings$);

  protected readonly addOpen = signal(false);
  protected readonly selected = signal<string | null>(null);

  protected readonly slotMinutes = computed(() => this.session.edition()?.booking.slotMinutes ?? 60);
  protected readonly mySlots = computed(() =>
    (this.slots() ?? []).filter((s) => s.expertEmail === this.session.email()),
  );
  private readonly bookingBySlot = computed(() => new Map((this.bookings() ?? []).map((b) => [b.slotId, b])));

  private readonly upcoming = computed(() => {
    const now = this.now().getTime();
    return this.mySlots().filter((s) => s.end.getTime() >= now);
  });
  private readonly pastSlots = computed(() => {
    const now = this.now().getTime();
    return this.mySlots().filter((s) => s.end.getTime() < now);
  });
  protected readonly pastCount = computed(() => this.pastSlots().length);

  protected readonly stats = computed(() => {
    const list = this.upcoming();
    const booked = list.filter((s) => s.booked).length;
    return { booked, free: list.length - booked };
  });

  private readonly upcomingDays = computed(() => this.toViews(groupByDay(this.upcoming(), (s) => s.start)));

  protected readonly strip = computed(() =>
    this.upcomingDays().map((d) => ({
      key: d.key,
      weekday: shortDay(d.day).split(' ')[0],
      date: d.day.getDate(),
      count: d.items.length,
    })),
  );

  /** The day shown; follows the first upcoming day until the expert picks one. */
  protected readonly picked = linkedSignal<string>(() => this.upcomingDays()[0]?.key ?? PAST);

  protected readonly shown = computed<DayView[]>(() => {
    const key = this.picked();
    if (key === PAST) return this.toViews(groupByDay(this.pastSlots(), (s) => s.start)).reverse();
    return this.upcomingDays().filter((d) => d.key === key);
  });

  protected readonly selectedSlot = computed(() => this.mySlots().find((s) => s.id === this.selected()) ?? null);

  /** Challenge days from today on, offered as chips in « Ajouter des créneaux ». */
  protected readonly challengeDays = computed(() => {
    const d = this.session.edition()?.dates;
    if (!d?.challengeStart || !d.challengeEnd) return [];
    const today = new Date(this.now().getFullYear(), this.now().getMonth(), this.now().getDate());
    const out: Date[] = [];
    const day = new Date(d.challengeStart.getFullYear(), d.challengeStart.getMonth(), d.challengeStart.getDate());
    while (day <= d.challengeEnd && out.length < MAX_DAY_CHIPS) {
      if (day >= today) out.push(new Date(day));
      day.setDate(day.getDate() + 1);
    }
    return out;
  });

  /** The place of the last slot created: most experts always use the same office. */
  protected readonly lastLocation = computed(() => {
    const withPlace = this.mySlots().filter((s) => s.location);
    const last = [...withPlace].sort(
      (a, b) => (b.createdAt?.getTime() ?? b.start.getTime()) - (a.createdAt?.getTime() ?? a.start.getTime()),
    )[0];
    return last?.location ?? '';
  });

  constructor() {
    // « Ajouter des créneaux » on Accueil opens the sheet directly (?add=1).
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((q) => {
        if (q.get('add')) this.addOpen.set(true);
      });
    // A slot deleted while its sheet is open closes the sheet.
    effect(() => {
      if (this.selected() && this.slots() && !this.selectedSlot()) this.selected.set(null);
    });
  }

  protected bookingOf(slot: Slot): Booking | null {
    return slot.booked ? (this.bookingBySlot().get(slot.id) ?? null) : null;
  }

  protected freeIn(slots: readonly Slot[]): Slot[] {
    return slots.filter((s) => !s.booked);
  }

  protected async run(action: 'move' | 'place' | 'cancel' | 'delete', slot: Slot, b: Booking | null): Promise<void> {
    this.selected.set(null);
    if (action === 'move' && b) await this.actions.move(b, this.slots() ?? []);
    if (action === 'place') await this.actions.editLocation(slot);
    if (action === 'cancel' && b) await this.actions.cancel(b);
    if (action === 'delete') await this.actions.deleteFree([slot]);
  }

  protected async create(batch: SlotBatch): Promise<void> {
    const eid = this.session.editionId();
    const email = this.session.email();
    if (!eid || !email) return;
    const done = await this.ui.busy(
      () =>
        this.repo
          .createSlots(eid, { email, name: this.session.displayName() }, batch.intervals, batch.location)
          .then(() => true),
      { success: `${counted(batch.intervals.length, 'créneau créé', 'créneaux créés')}.` },
    );
    if (done) {
      this.addOpen.set(false);
      this.picked.set(dayKey(batch.intervals[0].start));
    }
  }

  private toViews(days: { day: Date; items: Slot[] }[]): DayView[] {
    return days.map((d) => {
      const places = new Set(d.items.map((s) => s.location));
      return {
        key: dayKey(d.day),
        day: d.day,
        title: capitalize(lowerDay(d.day)),
        place: places.size === 1 ? [...places][0] : '',
        items: d.items,
      };
    });
  }
}
