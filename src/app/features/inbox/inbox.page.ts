import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { ViewDidEnter } from '@ionic/angular';

import { InboxService } from '../../core/notifications/inbox.service';
import type { NotificationKind, QueuedNotification } from '../../domain/models';
import { MeButtonComponent } from '../../shared/ds';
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

@Component({
  selector: 'app-inbox',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Notifications</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>
    <ion-content>
      <div class="page page--narrow">
        @if (inbox.items().length === 0) {
          <div class="empty">
            <ion-icon name="notifications-outline" />
            Aucune notification.
          </div>
        } @else {
          <ion-list lines="full" class="panel ion-no-padding">
            @for (n of inbox.items(); track n.id) {
              <ion-item [button]="!!n.link" (click)="open(n)" [detail]="!!n.link">
                <ion-icon
                  slot="start"
                  [name]="icons[n.kind] || 'notifications-outline'"
                  [class.row-icon--read]="!isNew(n)"
                />
                <ion-label class="ion-text-wrap">
                  <h3>
                    {{ n.title }}
                    @if (isNew(n)) {
                      <ion-badge color="primary">Nouveau</ion-badge>
                    }
                  </h3>
                  <p class="row-text">{{ n.body }}</p>
                  <p>{{ n.createdAt | frDate }}</p>
                </ion-label>
              </ion-item>
            }
          </ion-list>
          @if (inbox.items().length >= 50) {
            <p class="muted small">Les 50 dernières notifications sont affichées.</p>
          }
        }
      </div>
    </ion-content>
  `,
})
export class InboxPage implements ViewDidEnter {
  protected readonly inbox = inject(InboxService);
  private readonly router = inject(Router);
  protected readonly icons = ICONS;
  /** Read marker captured on entry, so new items stay highlighted while the page is open. */
  private readonly seenAtEntry = signal<number>(0);

  ionViewDidEnter(): void {
    this.seenAtEntry.set(this.inbox.seenAt()?.getTime() ?? 0);
    void this.inbox.markAllSeen().catch((e) => console.warn(e));
  }

  protected isNew(n: QueuedNotification): boolean {
    return (n.createdAt?.getTime() ?? 0) > this.seenAtEntry();
  }

  protected open(n: QueuedNotification): void {
    if (n.link?.startsWith('/app')) void this.router.navigateByUrl(n.link);
  }
}
