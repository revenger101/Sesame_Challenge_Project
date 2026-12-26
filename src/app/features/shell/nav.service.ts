import { computed, inject, Injectable } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { catchError, filter, map, of, switchMap } from 'rxjs';

import { EditionsRepository } from '../../core/data/editions.repository';
import { ErrorReportsRepository } from '../../core/data/error-reports.repository';
import { InboxService } from '../../core/notifications/inbox.service';
import { SessionService } from '../../core/session/session.service';
import type { AppRole, Edition } from '../../domain/models';

export interface NavItem {
  label: string;
  /** Label of the phone tab and of the tile in « Plus », when shorter. */
  short?: string;
  icon: string;
  url: string;
  roles?: AppRole[];
  /** False for pages reached from other screens, never as a phone tab. */
  tab?: boolean;
  badge?: () => number;
  /** Read after the number by screen readers. */
  badgeText?: string;
}

export interface NavSection {
  title: string | null;
  roles?: AppRole[];
  items: NavItem[];
}

const STAFF: AppRole[] = ['coordinator', 'admin'];

/** Phone tab bar: five tabs at most, so two role pages beside Accueil, Agenda and Messages. */
const MAX_ROLE_TABS = 2;

/**
 * What the person can open, for every navigation of the app: the side menu on
 * a computer, the tab bar on a phone, the « Plus » grid of the coordination
 * and the tools listed in « Moi ».
 */
@Injectable({ providedIn: 'root' })
export class NavService {
  private readonly session = inject(SessionService);
  private readonly inbox = inject(InboxService);
  private readonly errorReports = inject(ErrorReportsRepository);
  private readonly editionsRepo = inject(EditionsRepository);
  private readonly router = inject(Router);

  readonly home: NavItem = { label: 'Accueil', icon: 'home-outline', url: '/app/home' };
  readonly calendar: NavItem = {
    label: 'Calendrier',
    short: 'Agenda',
    icon: 'calendar-outline',
    url: '/app/calendar',
  };
  readonly notifications: NavItem = {
    label: 'Notifications',
    short: 'Messages',
    icon: 'notifications-outline',
    url: '/app/inbox',
    badge: () => this.inbox.unread(),
  };
  readonly dashboard: NavItem = {
    label: 'Tableau de bord',
    short: 'Pilotage',
    icon: 'stats-chart-outline',
    url: '/app/admin/dashboard',
  };
  readonly teams: NavItem = { label: 'Équipes', icon: 'people-outline', url: '/app/admin/teams' };
  readonly more: NavItem = { label: 'Plus', icon: 'grid-outline', url: '/app/more' };

  private readonly allSections: NavSection[] = [
    { title: null, items: [this.home, this.calendar, this.notifications] },
    {
      title: 'Mon Challenge',
      items: [
        { label: 'Mon équipe', short: 'Équipe', icon: 'people-outline', url: '/app/team', roles: ['student'] },
        {
          // Booked from Accueil and Agenda on a phone: no tab of its own.
          label: 'Rendez-vous experts',
          short: 'Rendez-vous',
          icon: 'time-outline',
          url: '/app/slots',
          roles: ['student'],
          tab: false,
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
      items: [this.dashboard, { label: 'Personnes', icon: 'person-outline', url: '/app/admin/people' }, this.teams],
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
        {
          label: 'Administrateurs',
          icon: 'shield-checkmark-outline',
          url: '/app/admin/admins',
          roles: ['admin'],
        },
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
        { label: 'Moi', icon: 'person-circle-outline', url: '/app/profile' },
        { label: 'Aide', icon: 'help-circle-outline', url: '/aide' },
      ],
    },
  ];

  /** Side menu: sections and items filtered by the roles of the signed-in person. */
  readonly sections = computed<NavSection[]>(() => {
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

  /** Pages of the person's own roles (team, slots, supervision, evaluations). */
  readonly rolePages = computed(() => this.sections().find((s) => s.title === 'Mon Challenge')?.items ?? []);

  private readonly roleTabs = computed(() => this.rolePages().filter((i) => i.tab !== false));

  /**
   * Phone tab bar. The coordination gets Pilotage, Équipes, Agenda and Plus;
   * everyone else Accueil, their role pages, Agenda and Messages. CSS shows it
   * below the split-pane breakpoint only, where the side menu is hidden.
   */
  readonly tabs = computed<NavItem[]>(() => {
    if (this.session.isStaff()) return [this.dashboard, this.teams, this.calendar, this.more];
    return [this.home, ...this.roleTabs().slice(0, MAX_ROLE_TABS), this.calendar, this.notifications];
  });

  /** Role pages without a tab (a third role, student booking), listed in « Moi » on a phone. */
  readonly overflow = computed<NavItem[]>(() =>
    this.session.isStaff() ? [] : this.rolePages().filter((i) => !this.tabs().includes(i)),
  );

  /** Tiles of « Plus »: every staff section, then the person's own role pages and Messages. */
  readonly tools = computed<NavSection[]>(() => {
    const onTabs = new Set(this.tabs().map((t) => t.url));
    const byTitle = (title: string) => this.sections().find((s) => s.title === title)?.items ?? [];
    const groups: NavSection[] = [
      { title: 'Suivi', items: [...byTitle('Pilotage'), ...byTitle('Activités')] },
      { title: 'Communication', items: [...byTitle('Communication'), this.notifications] },
      { title: 'Configuration', items: byTitle('Configuration') },
      { title: 'Mon Challenge', items: byTitle('Mon Challenge') },
    ];
    return groups
      .map((g) => ({ ...g, items: g.items.filter((i) => !onTabs.has(i.url)) }))
      .filter((g) => g.items.length > 0);
  });

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /**
   * The tab to highlight: the one whose address starts the current one. The
   * coordination's tools opened from « Plus » keep « Plus » lit, and its
   * Accueil stays under Pilotage until the two screens are merged.
   */
  readonly activeTab = computed<string | null>(() => {
    const path = this.url().split(/[?#]/)[0]!;
    const hit = this.tabs()
      .filter((t) => path === t.url || path.startsWith(t.url + '/'))
      .sort((a, b) => b.url.length - a.url.length)[0];
    if (hit) return hit.url;
    if (!this.session.isStaff()) return null;
    if (path === this.home.url) return this.dashboard.url;
    return path.startsWith('/app/admin/') || path === this.notifications.url ? this.more.url : null;
  });

  /** Where the Android back button ends up before leaving the app. */
  readonly start = computed(() => (this.session.isStaff() ? this.dashboard.url : this.home.url));

  readonly editions = toSignal(
    toObservable(this.session.isAdmin).pipe(
      switchMap((admin) =>
        admin ? this.editionsRepo.watchAll().pipe(catchError(() => of([] as Edition[]))) : of([] as Edition[]),
      ),
    ),
    { initialValue: [] as Edition[] },
  );

  /** An admin can switch editions as soon as one is not the one shown. */
  readonly canSwitchEdition = computed(() => {
    const list = this.editions();
    return (
      this.session.isAdmin() && (list.length > 1 || (list.length === 1 && this.session.editionId() !== list[0]!.id))
    );
  });

  async switchEdition(editionId: string): Promise<void> {
    if (editionId && editionId !== this.session.editionId()) await this.session.switchEdition(editionId);
  }
}
