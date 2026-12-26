import { Component, inject } from '@angular/core';
import { IonSelect, IonSelectOption } from '@ionic/angular';

import { SessionService } from '../../core/session/session.service';
import { DS } from '../../shared/ds';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { NavService } from '../shell/nav.service';

/**
 * « Plus », the fourth phone tab of the coordination: every backoffice tool
 * as a tile, grouped by theme, with the counts to deal with. On a computer
 * the side menu lists the same tools.
 */
@Component({
  selector: 'app-more',
  imports: [...IONIC, ...SHARED_PIPES, ...DS, IonSelect, IonSelectOption, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Plus</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>
    <ion-content>
      <div class="page page--narrow">
        @if (session.edition(); as edition) {
          <h2 class="ds-sec">Édition</h2>
          <div class="ds-list">
            @if (nav.canSwitchEdition()) {
              <button type="button" class="ds-row" aria-haspopup="listbox" (click)="editionSelect.open($event)">
                <span class="ds-row__icon"><ion-icon name="layers-outline" aria-hidden="true" /></span>
                <span class="ds-row__main">
                  <span class="ds-row__title">{{ edition.name }}</span>
                  <span class="ds-row__sub">{{ edition.phase | label: 'phase' }} · changer d’édition</span>
                </span>
                <ion-icon class="ds-row__end" name="chevron-expand-outline" aria-hidden="true" />
              </button>
            } @else {
              <div class="ds-row">
                <span class="ds-row__icon"><ion-icon name="layers-outline" aria-hidden="true" /></span>
                <span class="ds-row__main">
                  <span class="ds-row__title">{{ edition.name }}</span>
                  <span class="ds-row__sub">{{ edition.phase | label: 'phase' }}</span>
                </span>
              </div>
            }
          </div>
          <!-- Opened by the edition row above; kept out of the tab order. -->
          <ion-select
            #editionSelect
            class="side__edition-select"
            aria-hidden="true"
            tabindex="-1"
            interface="action-sheet"
            [value]="session.editionId()"
            (ionChange)="nav.switchEdition($event.detail.value)"
          >
            @for (e of nav.editions(); track e.id) {
              <ion-select-option [value]="e.id"
                >{{ e.name }}{{ e.id === session.activeEditionId() ? ' (active)' : ''
                }}{{ e.archived ? ' — archivée' : '' }}</ion-select-option
              >
            }
          </ion-select>
        }

        @for (group of nav.tools(); track group.title) {
          <h2 class="ds-sec">{{ group.title }}</h2>
          <ul class="ds-tools" [attr.data-group]="group.title">
            @for (tool of group.items; track tool.url) {
              <li>
                <a class="ds-tool" [routerLink]="tool.url">
                  @if (tool.badge && tool.badge() > 0) {
                    <span
                      class="ds-tool__badge"
                      [attr.aria-label]="tool.badge() + ' ' + (tool.badgeText ?? 'non lues')"
                      >{{ tool.badge() }}</span
                    >
                  }
                  <span class="ds-tool__icon"><ion-icon [name]="tool.icon" aria-hidden="true" /></span>
                  {{ tool.short ?? tool.label }}
                </a>
              </li>
            }
          </ul>
        }
      </div>
    </ion-content>
  `,
})
export class MorePage {
  protected readonly session = inject(SessionService);
  protected readonly nav = inject(NavService);
}
