import { Component, computed, inject, signal } from '@angular/core';

import { AgendaService, type AgendaKind } from '../../core/data/agenda.service';
import { groupByDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

type Range = 'upcoming' | 'past';

const KIND: Record<AgendaKind, { color: string; label: string }> = {
  workshop: { color: 'primary', label: 'Atelier' },
  booking: { color: 'secondary', label: 'Rendez-vous' },
  evaluation: { color: 'tertiary', label: 'Évaluation' },
};

@Component({
  selector: 'app-calendar',
  imports: [...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-menu-button /></ion-buttons>
        <ion-title>Calendrier</ion-title>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [value]="range()" (ionChange)="range.set($any($event.detail.value))">
          <ion-segment-button value="upcoming">À venir</ion-segment-button>
          <ion-segment-button value="past">Passé</ion-segment-button>
        </ion-segment>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        @if (agenda.loading()) {
          <ion-skeleton-text animated style="height: 80px" />
        } @else if (days().length === 0) {
          <div class="empty">
            <ion-icon name="calendar-outline" />
            {{ range() === 'upcoming' ? 'Aucune activité à venir.' : 'Aucune activité passée.' }}
          </div>
        } @else {
          @for (day of days(); track day.day.getTime()) {
            <div class="section-title">{{ day.day | frDate: 'day' }}</div>
            <ion-list lines="full" class="panel ion-no-padding">
              @for (item of day.items; track item.key) {
                <ion-item [routerLink]="item.kind === 'workshop' ? null : item.link" [detail]="false">
                  <app-time-tile slot="start" [start]="item.start" [end]="item.end" />
                  <div class="item-flex">
                    <ion-label class="ion-text-wrap">
                      <h3>{{ item.title }}</h3>
                      <p>{{ item.location || 'Lieu à confirmer' }}</p>
                      @if (item.kind === 'booking') {
                        <p>{{ item.subtitle }}</p>
                      }
                      @if (item.description) {
                        <p class="row-text">{{ item.description }}</p>
                      }
                    </ion-label>
                    <div class="item-flex__side">
                      <ion-badge [color]="kinds[item.kind].color">{{
                        item.kind === 'booking' ? kinds[item.kind].label : item.subtitle
                      }}</ion-badge>
                    </div>
                  </div>
                </ion-item>
              }
            </ion-list>
          }
        }
      </div>
    </ion-content>
  `,
})
export class CalendarPage {
  protected readonly agenda = inject(AgendaService);
  protected readonly kinds = KIND;
  protected readonly range = signal<Range>('upcoming');

  protected readonly days = computed(() => {
    const now = Date.now();
    const upcoming = this.range() === 'upcoming';
    const items = this.agenda.items().filter((i) => (upcoming ? i.end.getTime() >= now : i.end.getTime() < now));
    const days = groupByDay(items, (i) => i.start);
    return upcoming ? days : days.reverse();
  });
}
