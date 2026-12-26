import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { EditionData, live } from '../../core/data/edition-data.service';
import { ScheduleRepository } from '../../core/data/schedule.repository';
import { bookingRefusalLabel } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import type { Booking, Slot } from '../../domain/models';
import { checkBooking } from '../../domain/overlap';
import { clock } from '../../shared/clock';
import { MeButtonComponent } from '../../shared/ds';
import { countdown, dayKey, formatDate, groupByDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

type Tab = 'book' | 'mine';

/** Frequent subjects, offered as chips; the text field stays free. */
const TOPICS = [
  'Business model',
  'Étude de marché',
  'Prototype',
  'Financement',
  'Statut juridique',
  'Protection de l’idée',
] as const;

const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });

@Component({
  selector: 'app-booking',
  imports: [MeButtonComponent, FormsModule, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/app/home" text="" aria-label="Retour" />
        </ion-buttons>
        <ion-title>Rendez-vous expert</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        @if (!team()) {
          <div class="ds-empty">
            <div class="ds-empty__ill"><ion-icon name="people-outline" aria-hidden="true" /></div>
            <h3>D’abord une équipe</h3>
            <p>Les rendez-vous se réservent au nom de l’équipe. Rejoignez-en une ou créez la vôtre.</p>
            <ion-button routerLink="/app/team" style="margin-top: 14px">Mon équipe</ion-button>
          </div>
        } @else {
          <p class="ds-lead">{{ team()!.name }} · {{ quota() }}</p>

          <div class="ds-seg" role="tablist" aria-label="Rendez-vous">
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'book'" (click)="tab.set('book')">
              Réserver
            </button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'mine'" (click)="tab.set('mine')">
              Nos rendez-vous{{ upcomingMine().length ? ' · ' + upcomingMine().length : '' }}
            </button>
          </div>

          @if (tab() === 'book') {
            @if (!bookingConfig()?.enabled) {
              <div class="ds-card ds-empty">
                <div class="ds-empty__ill"><ion-icon name="time-outline" aria-hidden="true" /></div>
                <h3>Réservations fermées</h3>
                <p>La coordination ouvrira les réservations : vous recevrez une notification.</p>
              </div>
            } @else if (slots() === undefined) {
              <ion-skeleton-text animated style="height: 200px; border-radius: 18px" />
            } @else if (days().length === 0) {
              <div class="ds-card ds-empty">
                <div class="ds-empty__ill"><ion-icon name="time-outline" aria-hidden="true" /></div>
                <h3>Aucun créneau libre</h3>
                <p>Les experts ajoutent des créneaux au fil du Challenge. Revenez un peu plus tard.</p>
              </div>
            } @else {
              <div class="ds-days" role="group" aria-label="Jour">
                @for (d of days(); track d.key) {
                  <button type="button" [attr.aria-pressed]="d.key === dayShown()" (click)="day.set(d.key)">
                    {{ d.weekday }}<b>{{ d.date.getDate() }}</b
                    >{{ d.free }} libre{{ d.free > 1 ? 's' : '' }}
                  </button>
                }
              </div>

              @if (experts().length > 1) {
                <div class="ds-chips" role="group" aria-label="Expert">
                  <button
                    type="button"
                    class="ds-chip"
                    [attr.aria-pressed]="!expertFilter()"
                    (click)="expertFilter.set('')"
                  >
                    Tous les experts
                  </button>
                  @for (e of experts(); track e.email) {
                    <button
                      type="button"
                      class="ds-chip"
                      [attr.aria-pressed]="expertFilter() === e.email"
                      (click)="expertFilter.set(e.email)"
                    >
                      {{ e.name }}
                    </button>
                  }
                </div>
              }

              <h2 class="sr-only">{{ dayTitle() }}</h2>
              @if (daySlots().length === 0) {
                <div class="ds-card ds-empty"><p>Aucun créneau libre ce jour-là avec cet expert.</p></div>
              } @else {
                <ul class="ds-list">
                  @for (slot of daySlots(); track slot.id) {
                    <li class="ds-row" [class.ds-row--off]="!!refusal(slot)">
                      <span class="ds-ev__time"
                        >{{ slot.start | frDate: 'time' }}<small>{{ slot.end | frDate: 'time' }}</small></span
                      >
                      <span class="ds-row__main">
                        <span class="ds-row__title">{{ slot.expertName }}</span>
                        <span class="ds-row__sub">{{ refusal(slot) || slot.location || 'Lieu à confirmer' }}</span>
                      </span>
                      @if (!refusal(slot)) {
                        <ion-button
                          fill="outline"
                          size="small"
                          [disabled]="session.readOnly()"
                          [attr.aria-label]="'Réserver ' + slot.expertName + ' à ' + (slot.start | frDate: 'time')"
                          (click)="choose(slot)"
                          >Réserver</ion-button
                        >
                      }
                    </li>
                  }
                </ul>
              }
              <p class="ds-note">
                <ion-icon name="information-circle-outline" aria-hidden="true" />
                {{ rules() }}
              </p>
            }
          } @else {
            <h2 class="ds-sec">À venir</h2>
            @if (upcomingMine().length === 0) {
              <div class="ds-card ds-empty">
                <p>Aucun rendez-vous à venir.</p>
                @if (bookingConfig()?.enabled) {
                  <ion-button fill="clear" (click)="tab.set('book')">Réserver un créneau</ion-button>
                }
              </div>
            } @else {
              <ul class="ds-list">
                @for (b of upcomingMine(); track b.id) {
                  <li>
                    <div class="ds-ev ds-ev--lead" data-type="booking">
                      <span class="ds-ev__bar" aria-hidden="true"></span>
                      <span class="ds-ev__main">
                        <span class="ds-row__title"
                          >{{ b.start | frDate: 'day' }} · {{ b.start | frDate: 'time' }}</span
                        >
                        <span class="ds-row__sub">{{ expertName(b) }} · {{ b.location || 'Lieu à confirmer' }}</span>
                        <span class="ds-row__sub">{{ b.topic ? 'Sujet : ' + b.topic : 'Aucun sujet indiqué' }}</span>
                        <span class="ds-row__sub ds-small">Réservé par {{ memberName(b.bookedByEmail) }}</span>
                        @if (isFuture(b) && !session.readOnly()) {
                          <ion-button fill="clear" size="small" class="ds-inline-btn" (click)="editTopic(b)"
                            ><ion-icon slot="start" name="create-outline" />Modifier le sujet</ion-button
                          >
                        }
                      </span>
                      @if (soon(b); as badge) {
                        <span class="ds-ev__end ds-badge ds-badge--info">{{ badge }}</span>
                      }
                    </div>
                  </li>
                }
              </ul>
            }

            <h2 class="ds-sec">Passés</h2>
            @if (pastMine().length === 0) {
              <p class="ds-note" style="margin-top: 0">Aucun rendez-vous passé pour l’instant.</p>
            } @else {
              <ul class="ds-list">
                @for (b of pastMine(); track b.id) {
                  <li class="ds-row">
                    <span class="ds-row__main">
                      <span class="ds-row__title">{{ b.start | frDate: 'date' }} · {{ b.start | frDate: 'time' }}</span>
                      <span class="ds-row__sub">{{ expertName(b) }}{{ b.topic ? ' · ' + b.topic : '' }}</span>
                    </span>
                  </li>
                }
              </ul>
            }

            <p class="ds-note">
              <ion-icon name="information-circle-outline" aria-hidden="true" />
              Pour annuler ou déplacer un rendez-vous, contactez l’expert : lui seul peut le modifier.
            </p>
          }

          <ion-modal
            class="ds-sheet"
            [isOpen]="!!chosen()"
            [initialBreakpoint]="1"
            [breakpoints]="[0, 1]"
            (didDismiss)="chosen.set(null)"
          >
            <ng-template>
              @if (chosen(); as slot) {
                <form class="ds-sheet__body" (ngSubmit)="confirm(slot)">
                  <h2>Réserver ce créneau</h2>
                  <div class="ds-card" style="margin: 12px 0 4px">
                    <div class="ds-row">
                      <span class="ds-row__icon ds-row__icon--booking"
                        ><ion-icon name="time-outline" aria-hidden="true"
                      /></span>
                      <span class="ds-row__main">
                        <span class="ds-row__title"
                          >{{ slot.start | frDate: 'day' }} · {{ slot.start | frDate: 'time' }} –
                          {{ slot.end | frDate: 'time' }}</span
                        >
                        <span class="ds-row__sub"
                          >{{ slot.expertName }} · {{ slot.location || 'Lieu à confirmer' }}</span
                        >
                      </span>
                    </div>
                  </div>
                  <span class="ds-label" id="topic-label">Sujet du rendez-vous</span>
                  <div class="ds-chips ds-chips--wrap" role="group" aria-labelledby="topic-label">
                    @for (t of topics; track t) {
                      <button
                        type="button"
                        class="ds-chip"
                        [attr.aria-pressed]="topic() === t"
                        (click)="topic.set(topic() === t ? '' : t)"
                      >
                        {{ t }}
                      </button>
                    }
                  </div>
                  <ion-textarea
                    fill="outline"
                    aria-label="Précisions sur le sujet"
                    placeholder="Précisez si besoin (facultatif)"
                    name="details"
                    [rows]="2"
                    [autoGrow]="true"
                    [maxlength]="500"
                    [(ngModel)]="details"
                  />
                  <ion-button class="ds-block" type="submit" expand="block">Confirmer la réservation</ion-button>
                  <p class="ds-note" style="justify-content: center; text-align: center">
                    Toute l’équipe et l’expert sont prévenus.
                  </p>
                </form>
              }
            </ng-template>
          </ion-modal>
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
  protected readonly topics = TOPICS;

  protected readonly tab = signal<Tab>('book');
  protected readonly expertFilter = signal('');
  /** Day key picked in the strip; empty = the first day with free slots. */
  protected readonly day = signal('');
  protected readonly chosen = signal<Slot | null>(null);
  protected readonly topic = signal('');
  protected readonly details = signal('');
  /** Ticks every minute so that "too late" and past slots update while the page is open. */
  private readonly now = clock();

  protected readonly team = live(this.data.myTeam$);
  protected readonly slots = live(this.data.slots$);
  private readonly bookings = live(this.data.myTeamBookings$);
  private readonly workshops = live(this.data.workshops$);

  protected readonly bookingConfig = computed(() => this.session.edition()?.booking ?? null);

  constructor() {
    // A new expert filter may leave the picked day empty: fall back to the first day.
    effect(() => {
      const keys = this.days().map((d) => d.key);
      if (this.day() && !keys.includes(this.day())) this.day.set('');
    });
  }

  protected readonly experts = computed(() => {
    const map = new Map<string, string>();
    for (const s of this.slots() ?? []) if (!s.booked) map.set(s.expertEmail, s.expertName);
    return [...map].map(([email, name]) => ({ email, name })).sort((a, b) => a.name.localeCompare(b.name));
  });

  private readonly freeByDay = computed(() => {
    const now = this.now().getTime();
    const filter = this.expertFilter();
    const free = (this.slots() ?? []).filter(
      (s) => !s.booked && s.start.getTime() > now && (!filter || s.expertEmail === filter),
    );
    return groupByDay(free, (s) => s.start);
  });

  protected readonly days = computed(() =>
    this.freeByDay().map((d) => ({
      key: dayKey(d.day),
      date: d.day,
      weekday: weekday.format(d.day),
      free: d.items.length,
      items: d.items,
    })),
  );

  protected readonly dayShown = computed(() => this.day() || this.days()[0]?.key || '');
  protected readonly daySlots = computed(() => this.days().find((d) => d.key === this.dayShown())?.items ?? []);
  protected readonly dayTitle = computed(() => {
    const d = this.days().find((x) => x.key === this.dayShown());
    return d ? formatDate(d.date, 'day') : '';
  });

  /** Why a slot cannot be booked by my team, or null. */
  private readonly refusals = computed(() => {
    const team = this.team();
    const config = this.bookingConfig();
    const out = new Map<string, string>();
    if (!team || !config) return out;
    const now = this.now();
    for (const slot of this.daySlots()) {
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
    return out;
  });

  protected refusal(slot: Slot): string | null {
    return this.refusals().get(slot.id) ?? null;
  }

  protected readonly mine = computed(() =>
    [...(this.bookings() ?? [])].sort((a, b) => a.start.getTime() - b.start.getTime()),
  );
  protected readonly upcomingMine = computed(() => this.mine().filter((b) => b.end.getTime() > this.now().getTime()));
  protected readonly pastMine = computed(() =>
    this.mine()
      .filter((b) => b.end.getTime() <= this.now().getTime())
      .reverse(),
  );

  /** « 1 réservé, 1 restant » with a maximum, « 2 à venir » without. */
  protected readonly quota = computed(() => {
    const n = this.upcomingMine().length;
    const max = this.bookingConfig()?.maxActivePerTeam ?? null;
    if (max === null) return n === 0 ? 'aucun rendez-vous à venir' : `${n} à venir`;
    const left = Math.max(0, max - n);
    return `${n} réservé${n > 1 ? 's' : ''}, ${left} restant${left > 1 ? 's' : ''}`;
  });

  protected readonly rules = computed(() => {
    const c = this.bookingConfig();
    if (!c) return '';
    const lead = c.minLeadMinutes;
    const leadText =
      lead <= 0 ? '' : lead % 60 === 0 ? ` Au plus tard ${lead / 60} h avant.` : ` Au plus tard ${lead} min avant.`;
    const max = c.maxActivePerTeam ? ` ${c.maxActivePerTeam} rendez-vous à venir au maximum par équipe.` : '';
    return `Premier arrivé, premier servi : un créneau réservé disparaît pour les autres équipes.${leadText}${max}`;
  });

  protected isFuture(b: Booking): boolean {
    return b.start.getTime() > this.now().getTime();
  }

  protected soon(b: Booking): string | null {
    return countdown(b.start, b.end, this.now());
  }

  protected expertName(b: Booking): string {
    return (this.slots() ?? []).find((s) => s.expertEmail === b.expertEmail)?.expertName ?? b.expertEmail;
  }

  protected memberName(email: string): string {
    if (email === this.session.email()) return 'vous';
    const m = this.team()?.members[email];
    return m ? `${m.firstName} ${m.lastName}` : email;
  }

  protected choose(slot: Slot): void {
    this.topic.set('');
    this.details.set('');
    this.chosen.set(slot);
  }

  protected async confirm(slot: Slot): Promise<void> {
    const team = this.team();
    const eid = this.session.editionId();
    if (!team || !eid) return;
    const topic = [this.topic(), this.details().trim()].filter(Boolean).join(' : ');
    const done = await this.ui.busy(() => this.repo.book(eid, slot.id, team, topic).then(() => true), {
      success: 'Rendez-vous réservé. L’équipe et l’expert sont prévenus.',
    });
    if (done) {
      this.chosen.set(null);
      this.tab.set('mine');
    }
  }

  protected async editTopic(b: Booking): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    const topic = await this.ui.prompt({ header: 'Sujet du rendez-vous', value: b.topic, multiline: true });
    if (topic !== null && topic !== b.topic) await this.ui.busy(() => this.repo.updateTopic(eid, b, topic));
  }
}
