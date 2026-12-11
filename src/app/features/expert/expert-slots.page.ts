import { Component, computed, inject, signal } from '@angular/core';

import { EditionData, live } from '../../core/data/edition-data.service';
import { ScheduleRepository } from '../../core/data/schedule.repository';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import type { Booking, Slot } from '../../domain/models';
import { BookingActions } from '../../shared/booking-actions.service';
import { clock } from '../../shared/clock';
import { groupByDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { SlotGeneratorComponent, type SlotBatch } from '../../shared/slot-generator.component';
import { StatusBannerComponent } from '../../shared/status-banner.component';

type Range = 'upcoming' | 'past';

@Component({
  selector: 'app-expert-slots',
  imports: [...IONIC, ...SHARED_PIPES, StatusBannerComponent, SlotGeneratorComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-menu-button /></ion-buttons>
        <ion-title>Mes créneaux</ion-title>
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
        <div class="row">
          <ion-chip color="primary">{{ stats().total }} créneau(x)</ion-chip>
          <ion-chip color="success">{{ stats().booked }} réservé(s)</ion-chip>
          <ion-chip color="medium">{{ stats().free }} libre(s)</ion-chip>
        </div>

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
            <div class="row row--between">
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
                  <ion-label class="ion-text-wrap">
                    <h3>
                      {{ slot.start | frDate: 'time' }} – {{ slot.end | frDate: 'time' }} ·
                      {{ slot.location || 'Lieu à préciser' }}
                    </h3>
                    @if (bookingOf(slot); as b) {
                      <p>
                        <strong>{{ b.teamName }}</strong>{{ b.topic ? ' — ' + b.topic : '' }}
                      </p>
                      <p class="small">Réservé par {{ b.bookedByEmail }}</p>
                    } @else {
                      <p>Libre</p>
                    }
                  </ion-label>
                  @if (bookingOf(slot); as b) {
                    <ion-badge slot="end" color="success">Réservé</ion-badge>
                    @if (range() === 'upcoming' && !session.readOnly()) {
                      <ion-button slot="end" fill="clear" (click)="actions.move(b, slots() ?? [])" title="Déplacer"
                        ><ion-icon slot="icon-only" name="swap-horizontal-outline"
                      /></ion-button>
                      <ion-button slot="end" fill="clear" color="danger" (click)="actions.cancel(b)" title="Annuler"
                        ><ion-icon slot="icon-only" name="close-circle-outline"
                      /></ion-button>
                    }
                  } @else if (range() === 'upcoming' && !session.readOnly()) {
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

  protected readonly stats = computed(() => {
    const upcoming = this.mySlots().filter((s) => s.end.getTime() >= this.now().getTime());
    const booked = upcoming.filter((s) => s.booked).length;
    return { total: upcoming.length, booked, free: upcoming.length - booked };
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
        success: `${batch.intervals.length} créneau(x) créé(s).`,
      },
    );
  }
}
