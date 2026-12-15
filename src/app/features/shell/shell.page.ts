import { Component, computed, DestroyRef, inject, viewChild } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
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
import { catchError, of, switchMap } from 'rxjs';

import { EditionsRepository } from '../../core/data/editions.repository';
import { ErrorReportsRepository } from '../../core/data/error-reports.repository';
import { ROLE_LABELS } from '../../core/i18n/fr';
import { InboxService } from '../../core/notifications/inbox.service';
import { SessionService } from '../../core/session/session.service';
import { AppVersionService } from '../../core/ui/app-version.service';
import { UiService } from '../../core/ui/ui.service';
import type { AppRole, Edition } from '../../domain/models';
import { LabelPipe } from '../../shared/pipes';

interface MenuItem {
  label: string;
  /** Label of the phone tab, when the item is one. */
  short?: string;
  icon: string;
  url: string;
  roles?: AppRole[];
  badge?: () => number;
  /** Read after the number by screen readers. */
  badgeText?: string;
}

interface MenuSection {
  title: string | null;
  roles?: AppRole[];
  items: MenuItem[];
}

const STAFF: AppRole[] = ['coordinator', 'admin'];

/** Phone tab bar: home, at most two role pages, calendar, notifications. */
const MAX_ROLE_TABS = 2;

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
      <ion-menu contentId="main" type="overlay" class="side-menu">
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
        @if (tabs().length > 0) {
          <nav class="tabbar" id="app-tabbar" aria-label="Navigation rapide">
            @for (tab of tabs(); track tab.url) {
              <a
                class="tabbar__tab"
                [routerLink]="tab.url"
                routerDirection="root"
                routerLinkActive="tabbar__tab--on"
                ariaCurrentWhenActive="page"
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
        }
      </div>
    </ion-split-pane>
  `,
})
export class ShellPage {
  protected readonly session = inject(SessionService);
  protected readonly version = inject(AppVersionService);
  private readonly inbox = inject(InboxService);
  private readonly editionsRepo = inject(EditionsRepository);
  private readonly ui = inject(UiService);
  private readonly errorReports = inject(ErrorReportsRepository);
  private readonly router = inject(Router);
  private readonly nav = inject(NavController);
  private readonly outlet = viewChild.required(IonRouterOutlet);

  protected readonly editions = toSignal(
    toObservable(this.session.isAdmin).pipe(
      switchMap((admin) =>
        admin ? this.editionsRepo.watchAll().pipe(catchError(() => of([] as Edition[]))) : of([] as Edition[]),
      ),
    ),
    { initialValue: [] as Edition[] },
  );

  constructor() {
    // Back button of Android: previous page, then home, then out of the app.
    // Open dialogs and menus come first (Ionic, higher priorities).
    const back = inject(Platform).backButton.subscribeWithPriority(10, (next) => {
      if (!this.router.url.startsWith('/app')) next();
      else if (this.outlet().canGoBack()) void this.outlet().pop();
      else if (this.router.url !== this.home.url) void this.nav.navigateRoot(this.home.url);
      else void App.minimizeApp();
    });
    inject(DestroyRef).onDestroy(() => back.unsubscribe());
  }

  private readonly home: MenuItem = { label: 'Accueil', icon: 'home-outline', url: '/app/home' };
  private readonly calendar: MenuItem = {
    label: 'Calendrier',
    short: 'Agenda',
    icon: 'calendar-outline',
    url: '/app/calendar',
  };
  private readonly notifications: MenuItem = {
    label: 'Notifications',
    short: 'Messages',
    icon: 'notifications-outline',
    url: '/app/inbox',
    badge: () => this.inbox.unread(),
  };

  private readonly allSections: MenuSection[] = [
    { title: null, items: [this.home, this.calendar, this.notifications] },
    {
      title: 'Mon Challenge',
      items: [
        { label: 'Mon équipe', short: 'Équipe', icon: 'people-outline', url: '/app/team', roles: ['student'] },
        {
          label: 'Rendez-vous experts',
          short: 'Rendez-vous',
          icon: 'time-outline',
          url: '/app/slots',
          roles: ['student'],
        },
        { label: 'Mes créneaux', short: 'Créneaux', icon: 'time-outline', url: '/app/slots', roles: ['expert'] },
        {
          label: 'Encadrement',
          short: 'Encadrement',
          icon: 'school-outline',
          url: '/app/supervision',
          roles: ['supervisor'],
        },
        {
          label: 'Mes évaluations',
          short: 'Évaluations',
          icon: 'clipboard-outline',
          url: '/app/evaluations',
          roles: ['evaluator'],
        },
      ],
    },
    {
      title: 'Pilotage',
      roles: STAFF,
      items: [
        { label: 'Tableau de bord', icon: 'speedometer-outline', url: '/app/admin/dashboard' },
        { label: 'Personnes', icon: 'person-outline', url: '/app/admin/people' },
        { label: 'Équipes', icon: 'people-outline', url: '/app/admin/teams' },
      ],
    },
    {
      title: 'Activités',
      roles: STAFF,
      items: [
        { label: 'Ateliers', icon: 'easel-outline', url: '/app/admin/workshops' },
        { label: 'Présences', icon: 'checkmark-circle-outline', url: '/app/admin/attendance' },
        { label: 'Créneaux & rendez-vous', icon: 'time-outline', url: '/app/admin/slots' },
        { label: 'Évaluations', icon: 'clipboard-outline', url: '/app/admin/evaluations' },
        { label: 'Résultats', icon: 'trophy-outline', url: '/app/admin/results' },
      ],
    },
    {
      title: 'Communication',
      roles: STAFF,
      items: [
        { label: 'Diffusion', icon: 'megaphone-outline', url: '/app/admin/broadcast' },
        { label: 'Exports', icon: 'download-outline', url: '/app/admin/exports' },
      ],
    },
    {
      title: 'Configuration',
      roles: STAFF,
      items: [
        { label: 'Paramètres de l’édition', icon: 'settings-outline', url: '/app/admin/settings' },
        { label: 'Journal d’audit', icon: 'list-outline', url: '/app/admin/audit' },
        { label: 'Éditions', icon: 'layers-outline', url: '/app/admin/editions', roles: ['admin'] },
        { label: 'Administrateurs', icon: 'shield-checkmark-outline', url: '/app/admin/admins', roles: ['admin'] },
        {
          label: 'Erreurs signalées',
          icon: 'alert-circle-outline',
          url: '/app/admin/errors',
          roles: ['admin'],
          badge: () => this.errorReports.groups()?.length ?? 0,
          badgeText: 'à examiner',
        },
      ],
    },
    {
      title: 'Compte',
      items: [
        { label: 'Profil et notifications', icon: 'person-circle-outline', url: '/app/profile' },
        { label: 'Aide', icon: 'help-circle-outline', url: '/aide' },
      ],
    },
  ];

  /** Sections and items filtered by the roles of the signed-in person. */
  protected readonly sections = computed(() => {
    const roles = this.session.roles();
    const allowed = (r?: AppRole[]) => !r || r.some((x) => roles.includes(x));
    const seen = new Set<string>();
    return this.allSections
      .filter((s) => allowed(s.roles))
      .map((s) => ({
        ...s,
        // A person with two roles sharing a page (student + expert) sees it once.
        items: s.items.filter((i) => allowed(i.roles) && !seen.has(i.url) && (seen.add(i.url), true)),
      }))
      .filter((s) => s.items.length > 0);
  });

  /**
   * Phone tab bar for the people who use the app on the go (students, experts,
   * supervisors, evaluators). Staff work from the full menu. CSS shows the bar
   * only below the split-pane breakpoint, where the sidebar is hidden.
   */
  protected readonly tabs = computed<MenuItem[]>(() => {
    if (this.session.isStaff()) return [];
    const mine = this.sections().find((s) => s.title === 'Mon Challenge')?.items ?? [];
    if (mine.length === 0) return [];
    return [this.home, ...mine.slice(0, MAX_ROLE_TABS), this.calendar, this.notifications];
  });

  /** An admin can switch editions as soon as one is not the one shown. */
  protected readonly canSwitchEdition = computed(() => {
    const count = this.editions().length;
    return (
      this.session.isAdmin() && (count > 1 || (count === 1 && this.session.editionId() !== this.editions()[0]!.id))
    );
  });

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

  protected async switchEdition(editionId: string): Promise<void> {
    if (editionId && editionId !== this.session.editionId()) await this.session.switchEdition(editionId);
  }

  protected async signOut(): Promise<void> {
    const ok = await this.ui.confirm({ header: 'Se déconnecter ?', confirmText: 'Déconnexion' });
    if (ok) await this.session.signOut();
  }
}
