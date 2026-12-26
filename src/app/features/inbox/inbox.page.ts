import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { ViewDidEnter } from '@ionic/angular';

import { InboxService } from '../../core/notifications/inbox.service';
import type { NotificationKind, QueuedNotification } from '../../domain/models';
import { clock } from '../../shared/clock';
import { MeButtonComponent } from '../../shared/ds';
import { daysBetween, formatDate, groupByDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';

const ICONS: Record<NotificationKind, string> = {
  workshop: 'calendar-outline',
  booking: 'time-outline',
  evaluation: 'clipboard-outline',
  team: 'people-outline',
  broadcast: 'megaphone-outline',
};

type Filter = 'all' | 'new' | 'planning' | 'booking' | 'team' | 'broadcast';

/** Filter chips; « Planning » groups workshops and evaluations. */
const FILTERS: readonly { value: Exclude<Filter, 'all' | 'new'>; label: string; kinds: NotificationKind[] }[] = [
  { value: 'planning', label: 'Planning', kinds: ['workshop', 'evaluation'] },
  { value: 'booking', label: 'Rendez-vous', kinds: ['booking'] },
  { value: 'team', label: 'Équipe', kinds: ['team'] },
  { value: 'broadcast', label: 'Coordination', kinds: ['broadcast'] },
];

@Component({
  selector: 'app-inbox',
  imports: [NgTemplateOutlet, MeButtonComponent, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Messages</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>
    <ion-content>
      <div class="page page--narrow">
        @if (inbox.items().length === 0) {
          <div class="ds-empty">
            <div class="ds-empty__ill"><ion-icon name="notifications-outline" aria-hidden="true" /></div>
            <h3>Aucun message</h3>
            <p>
              Les changements de planning, les nouvelles de l’équipe et les annonces de la coordination arriveront ici.
            </p>
          </div>
        } @else {
          @if (newCount() > 0) {
            <p class="ds-lead">{{ newCount() }} nouveau{{ newCount() > 1 ? 'x' : '' }} depuis votre dernière visite</p>
          }
          <div class="ds-chips" role="group" aria-label="Filtrer les messages">
            <button type="button" class="ds-chip" [attr.aria-pressed]="filter() === 'all'" (click)="filter.set('all')">
              Tous
            </button>
            @if (newCount() > 0) {
              <button
                type="button"
                class="ds-chip"
                [attr.aria-pressed]="filter() === 'new'"
                (click)="filter.set('new')"
              >
                Nouveaux <span class="ds-chip__count">{{ newCount() }}</span>
              </button>
            }
            @for (f of filters(); track f.value) {
              <button
                type="button"
                class="ds-chip"
                [attr.aria-pressed]="filter() === f.value"
                (click)="filter.set(f.value)"
              >
                {{ f.label }}
              </button>
            }
          </div>

          @for (day of days(); track day.title) {
            <h2 class="ds-sec">{{ day.title }}</h2>
            <ul class="ds-list">
              @for (n of day.items; track n.id) {
                <li>
                  @if (target(n); as link) {
                    <button type="button" class="ds-row ds-row--top" (click)="open(link)">
                      <ng-container [ngTemplateOutlet]="msg" [ngTemplateOutletContext]="{ $implicit: n }" />
                    </button>
                  } @else {
                    <div class="ds-row ds-row--top">
                      <ng-container [ngTemplateOutlet]="msg" [ngTemplateOutletContext]="{ $implicit: n }" />
                    </div>
                  }
                </li>
              }
            </ul>
          }
          @if (days().length === 0) {
            <div class="ds-card ds-empty"><p>Aucun message dans ce filtre.</p></div>
          }
          @if (inbox.items().length >= 50) {
            <p class="ds-note">Les 50 derniers messages sont affichés.</p>
          }
        }
      </div>

      <ng-template #msg let-n>
        <span class="ds-row__icon" [attr.data-kind]="n.kind"><ion-icon [name]="iconOf(n)" aria-hidden="true" /></span>
        <span class="ds-row__main">
          <span class="ds-row__title" [class.ds-row__title--read]="!isNew(n)">{{ n.title }}</span>
          <span class="ds-row__sub ds-prewrap">{{ n.body }}</span>
          <span class="ds-row__sub ds-small">{{ stamp(n) }}</span>
        </span>
        @if (isNew(n)) {
          <span class="ds-unread"><span class="sr-only">Nouveau</span></span>
        }
      </ng-template>
    </ion-content>
  `,
})
export class InboxPage implements ViewDidEnter {
  protected readonly inbox = inject(InboxService);
  private readonly router = inject(Router);
  private readonly now = clock();
  protected readonly filter = signal<Filter>('all');
  /** Read marker captured on entry, so new items stay highlighted while the page is open. */
  private readonly seenAtEntry = signal<number>(0);

  ionViewDidEnter(): void {
    this.seenAtEntry.set(this.inbox.seenAt()?.getTime() ?? 0);
    void this.inbox.markAllSeen().catch((e) => console.warn(e));
  }

  protected isNew(n: QueuedNotification): boolean {
    return (n.createdAt?.getTime() ?? 0) > this.seenAtEntry();
  }

  protected readonly newCount = computed(() => this.inbox.items().filter((n) => this.isNew(n)).length);

  /** Only the chips that would show something. */
  protected readonly filters = computed(() => {
    const kinds = new Set(this.inbox.items().map((n) => n.kind));
    const shown = FILTERS.filter((f) => f.kinds.some((k) => kinds.has(k)));
    return shown.length > 1 ? shown : [];
  });

  protected readonly days = computed(() => {
    const f = this.filter();
    const kinds = FILTERS.find((x) => x.value === f)?.kinds;
    const items = this.inbox
      .items()
      .filter((n) => (f === 'all' ? true : f === 'new' ? this.isNew(n) : kinds!.includes(n.kind)));
    const now = this.now();
    // Newest first: the days and the messages inside each day.
    return groupByDay(items, (n) => n.createdAt ?? now)
      .reverse()
      .map((d) => {
        const ago = daysBetween(now, d.day);
        return {
          title: ago === 0 ? 'Aujourd’hui' : ago === 1 ? 'Hier' : formatDate(d.day, 'day'),
          items: d.items.reverse(),
        };
      });
  });

  protected iconOf(n: QueuedNotification): string {
    return ICONS[n.kind] ?? 'notifications-outline';
  }

  protected stamp(n: QueuedNotification): string {
    if (!n.createdAt) return '';
    const time = formatDate(n.createdAt, 'time');
    return n.kind === 'broadcast' ? `Coordination · ${time}` : time;
  }

  protected target(n: QueuedNotification): string | null {
    return n.link?.startsWith('/app') ? n.link : null;
  }

  protected open(link: string): void {
    void this.router.navigateByUrl(link);
  }
}
