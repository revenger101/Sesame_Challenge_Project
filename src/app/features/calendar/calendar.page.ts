import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DOCUMENT, inject, signal } from '@angular/core';

import { AgendaService } from '../../core/data/agenda.service';
import { SessionService } from '../../core/session/session.service';
import { clock } from '../../shared/clock';
import { MeButtonComponent, TypeLabelComponent } from '../../shared/ds';
import { capitalize, dayKey, groupByDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

type Range = 'upcoming' | 'past';

const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const month = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

@Component({
  selector: 'app-calendar',
  imports: [
    NgTemplateOutlet,
    MeButtonComponent,
    TypeLabelComponent,
    ...IONIC,
    ...SHARED_PIPES,
    ...UI,
    StatusBannerComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Agenda</ion-title>
        <ion-buttons slot="end">
          @if (canBook()) {
            <ion-button routerLink="/app/slots" aria-label="Réserver un rendez-vous expert"
              ><ion-icon slot="start" name="add-outline" />Rendez-vous</ion-button
            >
          }
          <app-me-button />
        </ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        <div class="ds-seg" role="tablist" aria-label="Période">
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="range() === 'upcoming'"
            (click)="range.set('upcoming')"
          >
            À venir
          </button>
          <button type="button" role="tab" [attr.aria-selected]="range() === 'past'" (click)="range.set('past')">
            Passées
          </button>
        </div>

        @if (agenda.loading()) {
          <ion-skeleton-text animated style="height: 200px; border-radius: 18px" />
        } @else if (days().length === 0) {
          <div class="ds-card ds-empty">
            <div class="ds-empty__ill"><ion-icon name="calendar-outline" aria-hidden="true" /></div>
            <h3>{{ range() === 'upcoming' ? 'Rien de prévu' : 'Rien pour l’instant' }}</h3>
            <p>
              {{
                range() === 'upcoming'
                  ? 'Les ateliers, rendez-vous et passages qui vous concernent apparaîtront ici.'
                  : 'Les activités terminées apparaîtront ici.'
              }}
            </p>
          </div>
        } @else {
          @if (range() === 'upcoming' && days().length > 1) {
            <p class="ds-lead" style="margin-bottom: 8px">{{ monthLabel() }}</p>
            <div class="ds-days" role="group" aria-label="Aller au jour">
              @for (d of strip(); track d.key) {
                <button type="button" [attr.aria-pressed]="d.key === picked()" (click)="goTo(d.key)">
                  {{ d.weekday }}<b>{{ d.date.getDate() }}</b
                  >{{ d.count }} act.
                </button>
              }
            </div>
          }

          @for (day of days(); track day.key) {
            <h2 class="ds-sec ds-sec--day" [id]="'day-' + day.key">
              {{ day.title }} <span>{{ day.items.length }} activité{{ day.items.length > 1 ? 's' : '' }}</span>
            </h2>
            <ul class="ds-list">
              @for (item of day.items; track item.key) {
                <li>
                  @if (item.kind === 'workshop') {
                    <button
                      type="button"
                      class="ds-ev"
                      [attr.data-type]="item.type"
                      [attr.aria-expanded]="item.description ? open() === item.key : null"
                      (click)="open.set(open() === item.key ? null : item.key)"
                    >
                      <ng-container *ngTemplateOutlet="row; context: { $implicit: item }" />
                    </button>
                  } @else {
                    <a class="ds-ev" [attr.data-type]="item.type" [routerLink]="item.link">
                      <ng-container *ngTemplateOutlet="row; context: { $implicit: item }" />
                    </a>
                  }
                </li>
              }
            </ul>
          }
        }
      </div>

      <ng-template #row let-item>
        <span class="ds-ev__bar" aria-hidden="true"></span>
        <span class="ds-ev__time"
          >{{ item.start | frDate: 'time' }}<small>{{ item.end | frDate: 'time' }}</small></span
        >
        <span class="ds-ev__main">
          <span class="ds-row__title">{{ item.title }}</span>
          <span class="ds-row__sub"
            >{{ item.location || 'Lieu à confirmer' }}{{ item.kind === 'booking' ? ' · ' + item.subtitle : '' }}</span
          >
          @if (item.description && open() === item.key) {
            <span class="ds-row__sub ds-prewrap">{{ item.description }}</span>
          }
          <app-type [type]="item.type" [label]="item.kind === 'booking' ? 'Rendez-vous' : item.subtitle" />
        </span>
      </ng-template>
    </ion-content>
  `,
})
export class CalendarPage {
  protected readonly agenda = inject(AgendaService);
  private readonly session = inject(SessionService);
  private readonly document = inject(DOCUMENT);
  private readonly now = clock();
  protected readonly range = signal<Range>('upcoming');
  /** Workshop whose description is unfolded. */
  protected readonly open = signal<string | null>(null);
  protected readonly picked = signal('');

  protected readonly canBook = computed(() => this.session.hasRole('student'));

  protected readonly days = computed(() => {
    const now = this.now().getTime();
    const upcoming = this.range() === 'upcoming';
    const items = this.agenda.items().filter((i) => (upcoming ? i.end.getTime() >= now : i.end.getTime() < now));
    const days = groupByDay(items, (i) => i.start).map((d) => ({
      ...d,
      key: dayKey(d.day),
      title: capitalize(
        new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(d.day),
      ),
    }));
    return upcoming ? days : days.reverse();
  });

  /** The next fourteen days that have activities. */
  protected readonly strip = computed(() =>
    this.days()
      .slice(0, 14)
      .map((d) => ({ key: d.key, date: d.day, weekday: weekday.format(d.day), count: d.items.length })),
  );

  protected readonly monthLabel = computed(() => {
    const first = this.days()[0]?.day;
    return first ? capitalize(month.format(first)) : '';
  });

  protected goTo(key: string): void {
    this.picked.set(key);
    this.document.getElementById('day-' + key)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
