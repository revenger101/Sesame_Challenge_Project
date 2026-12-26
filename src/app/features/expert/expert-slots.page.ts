import { Component, computed, inject, signal } from '@angular/core';

import { EditionData, live } from '../../core/data/edition-data.service';
import { ScheduleRepository } from '../../core/data/schedule.repository';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import type { Booking, Slot } from '../../domain/models';
import { counted, pluralOf } from '../../domain/plural';
import { BookingActions } from '../../shared/booking-actions.service';
import { clock } from '../../shared/clock';
import { MeButtonComponent } from '../../shared/ds';
import { groupByDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { SlotGeneratorComponent, type SlotBatch } from '../../shared/slot-generator.component';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI, type Stat } from '../../shared/ui';

type Range = 'upcoming' | 'past';

@Component({
  selector: 'app-expert-slots',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent, SlotGeneratorComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Mes créneaux</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [value]="range()" (ionChange)="range.set($any($event.detail.value))">
          <ion-segment-button value="upcoming">À venir</ion-segment-button>
          <ion-segment-button value="past">Passés</ion-segment-button>
        </ion-segment>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow stack">
        <app-stats [items]="counts()" />

        @if (range() === 'upcoming' && !session.readOnly()) {
          <app-slot-generator [existing]="mySlots()" [defaultMinutes]="slotMinutes()" (generate)="create($event)" />
        }

        @if (slots() === undefined) {
          <ion-skeleton-text animated style="height: 80px" />
        } @else if (days().length === 0) {
          <div class="empty">
            <ion-icon name="time-outline" />
            {{
              range() === 'upcoming'
                ? 'Aucun créneau à venir. Ajoutez vos disponibilités ci-dessus.'
                : 'Aucun créneau passé.'
            }}
          </div>
        }

        @for (day of days(); track day.day.getTime()) {
          <div>
            <div class="day-head">
              <div class="section-title">{{ day.day | frDate: 'day' }}</div>
              @if (range() === 'upcoming' && freeIn(day.items).length > 1) {
                <ion-button size="small" fill="clear" color="danger" (click)="actions.deleteFree(day.items)"
                  >Supprimer les libres</ion-button
                >
              }
            </div>
            <ion-list lines="full" class="panel ion-no-padding">
              @for (slot of day.items; track slot.id) {
                <ion-item>
                  <app-time-tile slot="start" [start]="slot.start" [end]="slot.end" [on]="slot.booked" />
                  <div class="item-flex">
                    <ion-label class="ion-text-wrap">
                      @if (bookingOf(slot); as b) {
                        <h3>{{ b.teamName }}</h3>
                        <p>{{ slot.location || 'Lieu à préciser' }}</p>
                        @if (b.topic) {
                          <p class="row-text">{{ b.topic }}</p>
                        }
                        <p class="break">Réservé par {{ b.bookedByEmail }}</p>
                      } @else {
                        <h3>Libre</h3>
                        <p>{{ slot.location || 'Lieu à préciser' }}</p>
                      }
                    </ion-label>
                    <div class="item-flex__side">
                      @if (bookingOf(slot); as b) {
                        <ion-badge color="success">Réservé</ion-badge>
                        @if (range() === 'upcoming' && !session.readOnly()) {
                          <ion-button
                            class="icon-btn"
                            fill="clear"
                            (click)="actions.move(b, slots() ?? [])"
                            title="Déplacer"
                            aria-label="Déplacer"
                            ><ion-icon slot="icon-only" name="swap-horizontal-outline"
                          /></ion-button>
                          <ion-button
                            class="icon-btn"
                            fill="clear"
                            color="danger"
                            (click)="actions.cancel(b)"
                            title="Annuler"
                            aria-label="Annuler"
                            ><ion-icon slot="icon-only" name="close-circle-outline"
                          /></ion-button>
                        }
                      } @else if (range() === 'upcoming' && !session.readOnly()) {
                        <ion-button
                          class="icon-btn"
                          fill="clear"
                          (click)="actions.editLocation(slot)"
                          title="Lieu"
                          aria-label="Lieu"
                          ><ion-icon slot="icon-only" name="location-outline"
                        /></ion-button>
                        <ion-button
                          class="icon-btn"
                          fill="clear"
                          color="danger"
                          (click)="actions.deleteFree([slot])"
                          title="Supprimer"
                          aria-label="Supprimer"
                          ><ion-icon slot="icon-only" name="trash-outline"
                        /></ion-button>
                      }
                    </div>
                  </div>
                </ion-item>
              }
            </ion-list>
          </div>
        }
      </div>
    </ion-content>
  `,
})
export class ExpertSlotsPage {
  protected readonly session = inject(SessionService);
  protected readonly actions = inject(BookingActions);
  private readonly data = inject(EditionData);
  private readonly repo = inject(ScheduleRepository);
  private readonly ui = inject(UiService);
  private readonly now = clock();

  protected readonly range = signal<Range>('upcoming');
  protected readonly slots = live(this.data.slots$);
  private readonly bookings = live(this.data.expertBookings$);

  protected readonly slotMinutes = computed(() => this.session.edition()?.booking.slotMinutes ?? 60);
  protected readonly mySlots = computed(() =>
    (this.slots() ?? []).filter((s) => s.expertEmail === this.session.email()),
  );
  private readonly bookingBySlot = computed(() => new Map((this.bookings() ?? []).map((b) => [b.slotId, b])));

  private readonly stats = computed(() => {
    const upcoming = this.mySlots().filter((s) => s.end.getTime() >= this.now().getTime());
    const booked = upcoming.filter((s) => s.booked).length;
    return { total: upcoming.length, booked, free: upcoming.length - booked };
  });

  protected readonly counts = computed<Stat[]>(() => {
    const s = this.stats();
    return [
      { value: s.total, label: pluralOf(s.total, 'créneau à venir', 'créneaux à venir') },
      { value: s.booked, label: pluralOf(s.booked, 'réservé'), tone: s.booked ? 'success' : 'neutral' },
      { value: s.free, label: pluralOf(s.free, 'libre') },
    ];
  });

  protected readonly days = computed(() => {
    const now = this.now().getTime();
    const upcoming = this.range() === 'upcoming';
    const list = this.mySlots().filter((s) => (upcoming ? s.end.getTime() >= now : s.end.getTime() < now));
    const days = groupByDay(list, (s) => s.start);
    return upcoming ? days : days.reverse();
  });

  protected bookingOf(slot: Slot): Booking | null {
    return slot.booked ? (this.bookingBySlot().get(slot.id) ?? null) : null;
  }

  protected freeIn(slots: readonly Slot[]): Slot[] {
    return slots.filter((s) => !s.booked);
  }

  protected async create(batch: SlotBatch): Promise<void> {
    const eid = this.session.editionId();
    const email = this.session.email();
    if (!eid || !email) return;
    await this.ui.busy(
      () => this.repo.createSlots(eid, { email, name: this.session.displayName() }, batch.intervals, batch.location),
      {
        success: `${counted(batch.intervals.length, 'créneau créé', 'créneaux créés')}.`,
      },
    );
  }
}
