import { Component, computed, inject, signal } from '@angular/core';

import { EditionData, live } from '../../core/data/edition-data.service';
import { ScheduleRepository } from '../../core/data/schedule.repository';
import { bookingRefusalLabel } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import type { Booking, Slot } from '../../domain/models';
import { checkBooking } from '../../domain/overlap';
import { clock } from '../../shared/clock';
import { groupByDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';

type Tab = 'book' | 'mine';

@Component({
  selector: 'app-booking',
  imports: [...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-menu-button /></ion-buttons>
        <ion-title>Rendez-vous experts</ion-title>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [value]="tab()" (ionChange)="tab.set($any($event.detail.value))">
          <ion-segment-button value="book">Réserver</ion-segment-button>
          <ion-segment-button value="mine">Nos rendez-vous ({{ upcomingMine().length }})</ion-segment-button>
        </ion-segment>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        @if (!team()) {
          <div class="empty">
            <ion-icon name="people-outline" />
            Rejoignez une équipe pour réserver un rendez-vous avec un expert TSP.
          </div>
        } @else if (tab() === 'book') {
          @if (!bookingConfig()?.enabled) {
            <div class="callout callout--info">Les réservations ne sont pas ouvertes pour le moment.</div>
          } @else {
            <p class="muted small">
              Réservation pour l’équipe « {{ team()!.name }} ». Premier arrivé, premier servi : un créneau réservé
              disparaît pour les autres équipes.
              @if (bookingConfig()!.maxActivePerTeam) {
                Maximum {{ bookingConfig()!.maxActivePerTeam }} rendez-vous à venir par équipe.
              }
            </p>
          }
          @if (experts().length > 1) {
            <ion-select
              class="pill"
              label="Expert"
              interface="popover"
              [value]="expertFilter()"
              (ionChange)="expertFilter.set($event.detail.value)"
            >
              <ion-select-option value="">Tous les experts</ion-select-option>
              @for (e of experts(); track e.email) {
                <ion-select-option [value]="e.email">{{ e.name }}</ion-select-option>
              }
            </ion-select>
          }
          @if (slots() === undefined) {
            <ion-skeleton-text animated style="height: 80px" />
          } @else if (freeByDay().length === 0) {
            <div class="empty">
              <ion-icon name="time-outline" />
              Aucun créneau libre pour le moment.
            </div>
          } @else {
            @for (day of freeByDay(); track day.day.getTime()) {
              <div class="section-title">{{ day.day | frDate: 'day' }}</div>
              <ion-list lines="full" class="panel ion-no-padding">
                @for (slot of day.items; track slot.id) {
                  <ion-item>
                    <ion-label class="ion-text-wrap">
                      <h3>
                        {{ slot.start | frDate: 'time' }} – {{ slot.end | frDate: 'time' }} · {{ slot.expertName }}
                      </h3>
                      <p>{{ slot.location || 'Lieu à confirmer' }}</p>
                      @if (refusal(slot); as reason) {
                        <p>
                          <ion-text color="warning">{{ reason }}</ion-text>
                        </p>
                      }
                    </ion-label>
                    <ion-button slot="end" [disabled]="!!refusal(slot) || session.readOnly()" (click)="book(slot)"
                      >Réserver</ion-button
                    >
                  </ion-item>
                }
              </ion-list>
            }
          }
        } @else {
          @if (mine().length === 0) {
            <div class="empty">
              <ion-icon name="time-outline" />
              Aucun rendez-vous réservé.
            </div>
          } @else {
            <ion-list lines="full" class="panel ion-no-padding">
              @for (b of mine(); track b.id) {
                <ion-item>
                  <ion-label class="ion-text-wrap">
                    <h3>{{ b.start | frDate: 'range' : b.end }}</h3>
                    <p>{{ expertName(b) }} · {{ b.location || 'Lieu à confirmer' }}</p>
                    <p>Sujet : {{ b.topic || '—' }}</p>
                  </ion-label>
                  @if (isFuture(b)) {
                    <ion-button slot="end" fill="clear" (click)="editTopic(b)"
                      ><ion-icon slot="icon-only" name="create-outline"
                    /></ion-button>
                  } @else {
                    <ion-badge slot="end" color="medium">Passé</ion-badge>
                  }
                </ion-item>
              }
            </ion-list>
            <p class="muted small">
              Pour annuler ou déplacer un rendez-vous, contactez l’expert : lui seul peut le modifier.
            </p>
          }
        }
      </div>
    </ion-content>
  `,
})
export class BookingPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly repo = inject(ScheduleRepository);
  private readonly ui = inject(UiService);

  protected readonly tab = signal<Tab>('book');
  protected readonly expertFilter = signal('');
  /** Ticks every minute so that "too late" and past slots update while the page is open. */
  private readonly now = clock();

  protected readonly team = live(this.data.myTeam$);
  protected readonly slots = live(this.data.slots$);
  private readonly bookings = live(this.data.myTeamBookings$);
  private readonly workshops = live(this.data.workshops$);

  protected readonly bookingConfig = computed(() => this.session.edition()?.booking ?? null);

  protected readonly experts = computed(() => {
    const map = new Map<string, string>();
    for (const s of this.slots() ?? []) map.set(s.expertEmail, s.expertName);
    return [...map].map(([email, name]) => ({ email, name })).sort((a, b) => a.name.localeCompare(b.name));
  });

  protected readonly freeByDay = computed(() => {
    const now = this.now().getTime();
    const filter = this.expertFilter();
    const free = (this.slots() ?? []).filter(
      (s) => !s.booked && s.start.getTime() > now && (!filter || s.expertEmail === filter),
    );
    return groupByDay(free, (s) => s.start);
  });

  /** Why a slot cannot be booked by my team, or null. */
  private readonly refusals = computed(() => {
    const team = this.team();
    const config = this.bookingConfig();
    const out = new Map<string, string>();
    if (!team || !config) return out;
    const now = this.now();
    for (const day of this.freeByDay()) {
      for (const slot of day.items) {
        const r = checkBooking({
          slot,
          team,
          workshops: this.workshops() ?? [],
          teamBookings: this.bookings() ?? [],
          config,
          now,
        });
        if (r) out.set(slot.id, bookingRefusalLabel(r));
      }
    }
    return out;
  });

  protected refusal(slot: Slot): string | null {
    return this.refusals().get(slot.id) ?? null;
  }

  protected readonly mine = computed(() =>
    [...(this.bookings() ?? [])].sort((a, b) => b.start.getTime() - a.start.getTime()),
  );
  protected readonly upcomingMine = computed(() => this.mine().filter((b) => b.end.getTime() > this.now().getTime()));

  protected isFuture(b: Booking): boolean {
    return b.start.getTime() > this.now().getTime();
  }

  protected expertName(b: Booking): string {
    return (this.slots() ?? []).find((s) => s.expertEmail === b.expertEmail)?.expertName ?? b.expertEmail;
  }

  protected async book(slot: Slot): Promise<void> {
    const team = this.team();
    const eid = this.session.editionId();
    if (!team || !eid) return;
    const topic = await this.ui.prompt({
      header: 'Réserver ce créneau',
      message: `${slot.expertName} — ${slot.start.toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' })}. Sujet à aborder (facultatif) :`,
      placeholder: 'Ex. : modèle économique, prototype…',
      multiline: true,
    });
    if (topic === null) return;
    const done = await this.ui.busy(() => this.repo.book(eid, slot.id, team, topic).then(() => true), {
      success: 'Rendez-vous réservé. L’équipe et l’expert sont notifiés.',
    });
    if (done) this.tab.set('mine');
  }

  protected async editTopic(b: Booking): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    const topic = await this.ui.prompt({ header: 'Sujet du rendez-vous', value: b.topic, multiline: true });
    if (topic !== null && topic !== b.topic) await this.ui.busy(() => this.repo.updateTopic(eid, b, topic));
  }
}
