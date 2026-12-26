import { Component, computed, DestroyRef, inject, viewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { App } from '@capacitor/app';
import {
  IonContent,
  IonIcon,
  IonMenu,
  IonMenuToggle,
  IonRouterLinkWithHref,
  IonRouterOutlet,
  IonSelect,
  IonSelectOption,
  IonSplitPane,
  NavController,
  Platform,
} from '@ionic/angular';

import { ROLE_LABELS } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import { AppVersionService } from '../../core/ui/app-version.service';
import { UiService } from '../../core/ui/ui.service';
import { LabelPipe } from '../../shared/pipes';

import { NavService } from './nav.service';

@Component({
  selector: 'app-shell',
  imports: [
    RouterLink,
    RouterLinkActive,
    IonRouterLinkWithHref,
    IonSplitPane,
    IonMenu,
    IonContent,
    IonMenuToggle,
    IonIcon,
    IonSelect,
    IonSelectOption,
    IonRouterOutlet,
    LabelPipe,
  ],
  template: `
    <ion-split-pane contentId="main" when="lg">
      <ion-menu contentId="main" type="overlay" class="side-menu" [swipeGesture]="false">
        <ion-content class="side-menu__content">
          <nav class="side" aria-label="Menu principal">
            <ion-menu-toggle [autoHide]="false">
              <a class="side__brand" routerLink="/app/home" routerDirection="root">
                <img src="assets/brand/sesame-lockup-white.svg" alt="SESAME" width="96" height="40" />
                <span class="side__product">Challenge</span>
              </a>
            </ion-menu-toggle>

            @if (canSwitchEdition()) {
              <button
                type="button"
                class="side__edition side__edition--button"
                aria-haspopup="listbox"
                [attr.aria-label]="
                  (session.edition() ? 'Édition consultée : ' + session.edition()!.name + '. ' : '') +
                  'Changer d’édition'
                "
                (click)="editionSelect.open($event)"
              >
                <span class="live" [class.live--off]="!session.isViewingActive()"></span>
                <span class="side__edition-text">
                  {{ session.edition()?.name ?? 'Choisir une édition' }}
                  <small>{{
                    session.edition() ? (session.edition()!.phase | label: 'phase') : 'Aucune édition consultée'
                  }}</small>
                </span>
                <ion-icon name="chevron-expand-outline" aria-hidden="true" />
              </button>
              <!-- Opened by the edition card above; kept out of the tab order. -->
              <ion-select
                #editionSelect
                class="side__edition-select"
                aria-hidden="true"
                tabindex="-1"
                interface="popover"
                [interfaceOptions]="{ cssClass: 'edition-popover' }"
                [value]="session.editionId()"
                (ionChange)="switchEdition($event.detail.value)"
              >
                @for (e of editions(); track e.id) {
                  <ion-select-option [value]="e.id"
                    >{{ e.name }}{{ e.id === session.activeEditionId() ? ' (active)' : ''
                    }}{{ e.archived ? ' — archivée' : '' }}</ion-select-option
                  >
                }
              </ion-select>
            } @else if (session.edition(); as edition) {
              <div class="side__edition">
                <span class="live" [class.live--off]="!session.isViewingActive()"></span>
                <span class="side__edition-text">
                  {{ edition.name }}
                  <small>{{ edition.phase | label: 'phase' }}</small>
                </span>
              </div>
            }

            @for (section of sections(); track section.title) {
              <div class="side__section" role="group" [attr.aria-label]="section.title">
                @if (section.title) {
                  <h2 class="side__title">{{ section.title }}</h2>
                }
                @for (item of section.items; track item.url) {
                  <ion-menu-toggle [autoHide]="false">
                    <a
                      class="nav"
                      [routerLink]="item.url"
                      routerDirection="root"
                      routerLinkActive="nav--on"
                      ariaCurrentWhenActive="page"
                    >
                      <ion-icon [name]="item.icon" aria-hidden="true" />
                      <span class="nav__label">{{ item.label }}</span>
                      @if (item.badge && item.badge() > 0) {
                        <span
                          class="nav__badge"
                          [attr.aria-label]="item.badge() + ' ' + (item.badgeText ?? 'non lues')"
                          >{{ item.badge() }}</span
                        >
                      }
                    </a>
                  </ion-menu-toggle>
                }
              </div>
            }

            <div class="side__spacer"></div>
            <div class="side__me">
              <span class="avatar" aria-hidden="true">{{ initials() }}</span>
              <span class="side__me-text">
                <span class="side__me-name">{{ session.displayName() }}</span>
                <small>{{ roleLine() }}</small>
              </span>
              <button
                type="button"
                class="side__signout"
                aria-label="Se déconnecter"
                title="Se déconnecter"
                (click)="signOut()"
              >
                <ion-icon name="log-out-outline" aria-hidden="true" />
              </button>
            </div>
            <p class="side__foot">
              Université SESAME · Projet PDS
              <br /><a routerLink="/confidentialite">Confidentialité</a>
              @if (version.label(); as label) {
                · {{ label }}
              }
            </p>
          </nav>
        </ion-content>
      </ion-menu>

      <div class="ion-page app-main" id="main">
        <ion-router-outlet />
        <nav class="tabbar" id="app-tabbar" aria-label="Navigation principale">
          @for (tab of tabs(); track tab.url) {
            <a
              class="tabbar__tab"
              [class.tabbar__tab--on]="nav.activeTab() === tab.url"
              [attr.aria-current]="nav.activeTab() === tab.url ? 'page' : null"
              [routerLink]="tab.url"
              routerDirection="root"
            >
              <span class="tabbar__icon">
                <ion-icon [name]="tab.icon" aria-hidden="true" />
                @if (tab.badge && tab.badge() > 0) {
                  <span class="tabbar__badge" [attr.aria-label]="tab.badge() + ' non lues'">{{
                    tab.badge()! > 99 ? '99+' : tab.badge()
                  }}</span>
                }
              </span>
              <span class="tabbar__label">{{ tab.short ?? tab.label }}</span>
            </a>
          }
        </nav>
      </div>
    </ion-split-pane>
  `,
})
export class ShellPage {
  protected readonly session = inject(SessionService);
  protected readonly version = inject(AppVersionService);
  protected readonly nav = inject(NavService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);
  private readonly navCtrl = inject(NavController);
  private readonly outlet = viewChild.required(IonRouterOutlet);

  protected readonly sections = this.nav.sections;
  protected readonly tabs = this.nav.tabs;
  protected readonly editions = this.nav.editions;
  protected readonly canSwitchEdition = this.nav.canSwitchEdition;

  constructor() {
    // Back button of Android: previous page, then the start tab, then out of the app.
    // Open dialogs and menus come first (Ionic, higher priorities).
    const back = inject(Platform).backButton.subscribeWithPriority(10, (next) => {
      if (!this.router.url.startsWith('/app')) next();
      else if (this.outlet().canGoBack()) void this.outlet().pop();
      else if (this.router.url !== this.nav.start()) void this.navCtrl.navigateRoot(this.nav.start());
      else void App.minimizeApp();
    });
    inject(DestroyRef).onDestroy(() => back.unsubscribe());
  }

  protected readonly initials = computed(() => {
    const me = this.session.me();
    const parts = me ? [me.firstName, me.lastName] : (this.session.displayName() ?? '').split(/\s+/);
    const letters = parts
      .filter((p): p is string => !!p && p.trim().length > 0)
      .map((p) => p.trim()[0]!.toUpperCase())
      .join('');
    return letters.slice(0, 2) || '?';
  });

  protected readonly roleLine = computed(() => {
    const roles = this.session.roles();
    if (roles.length === 0) return this.session.email() ?? '';
    return roles.map((r) => ROLE_LABELS[r]).join(' · ');
  });

  protected switchEdition(editionId: string): Promise<void> {
    return this.nav.switchEdition(editionId);
  }

  protected async signOut(): Promise<void> {
    const ok = await this.ui.confirm({ header: 'Se déconnecter ?', confirmText: 'Déconnexion' });
    if (ok) await this.session.signOut();
  }
}
