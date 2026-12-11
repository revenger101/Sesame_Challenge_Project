import { Component, computed, inject } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink, RouterLinkActive } from '@angular/router';
import {
  IonBadge,
  IonChip,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonListHeader,
  IonMenu,
  IonMenuToggle,
  IonNote,
  IonRouterLink,
  IonRouterOutlet,
  IonSelect,
  IonSelectOption,
  IonSplitPane,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { catchError, of, switchMap } from 'rxjs';

import { EditionsRepository } from '../../core/data/editions.repository';
import { InboxService } from '../../core/notifications/inbox.service';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import type { AppRole, Edition } from '../../domain/models';
import { LabelPipe } from '../../shared/pipes';

interface MenuItem {
  label: string;
  icon: string;
  url: string;
  roles?: AppRole[];
  badge?: () => number;
}

interface MenuSection {
  title: string | null;
  roles?: AppRole[];
  items: MenuItem[];
}

const STAFF: AppRole[] = ['coordinator', 'admin'];

@Component({
  selector: 'app-shell',
  imports: [
    RouterLink,
    RouterLinkActive,
    IonRouterLink,
    IonSplitPane,
    IonMenu,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonList,
    IonListHeader,
    IonMenuToggle,
    IonItem,
    IonIcon,
    IonLabel,
    IonBadge,
    IonNote,
    IonChip,
    IonSelect,
    IonSelectOption,
    IonRouterOutlet,
    LabelPipe,
  ],
  template: `
    <ion-split-pane contentId="main" when="lg">
      <ion-menu contentId="main" type="overlay">
        <ion-header>
          <ion-toolbar color="primary">
            <ion-title>Challenge</ion-title>
          </ion-toolbar>
        </ion-header>
        <ion-content>
          <div class="ion-padding-horizontal ion-padding-top">
            <strong>{{ session.displayName() }}</strong>
            <div class="muted small">{{ session.email() }}</div>
            <div class="row ion-margin-top">
              @for (role of session.roles(); track role) {
                <ion-chip color="primary" class="ion-no-margin">{{ role | label: 'role' }}</ion-chip>
              }
            </div>
            @if (session.edition(); as edition) {
              <div class="small ion-margin-top">
                {{ edition.name }}
                <div class="muted">{{ edition.phase | label: 'phase' }}</div>
              </div>
            }
            @if (session.isAdmin() && editions().length > 0) {
              <ion-select
                class="ion-margin-top"
                label="Édition consultée"
                labelPlacement="stacked"
                interface="popover"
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
            }
          </div>

          @for (section of sections(); track section.title) {
            <ion-list lines="none">
              @if (section.title) {
                <ion-list-header>{{ section.title }}</ion-list-header>
              }
              @for (item of section.items; track item.url) {
                <ion-menu-toggle [autoHide]="false">
                  <ion-item
                    button
                    [routerLink]="item.url"
                    routerLinkActive="selected"
                    #rla="routerLinkActive"
                    [color]="rla.isActive ? 'light' : undefined"
                    detail="false"
                  >
                    <ion-icon slot="start" [name]="item.icon" [color]="rla.isActive ? 'primary' : 'medium'" />
                    <ion-label>{{ item.label }}</ion-label>
                    @if (item.badge && item.badge() > 0) {
                      <ion-badge slot="end" color="danger">{{ item.badge() }}</ion-badge>
                    }
                  </ion-item>
                </ion-menu-toggle>
              }
            </ion-list>
          }

          <ion-list lines="none">
            <ion-item button (click)="signOut()" detail="false">
              <ion-icon slot="start" name="log-out-outline" color="medium" />
              <ion-label>Se déconnecter</ion-label>
            </ion-item>
          </ion-list>
          <ion-note class="ion-padding small">Université SESAME · Projet PDS</ion-note>
        </ion-content>
      </ion-menu>

      <ion-router-outlet id="main" />
    </ion-split-pane>
  `,
})
export class ShellPage {
  protected readonly session = inject(SessionService);
  private readonly inbox = inject(InboxService);
  private readonly editionsRepo = inject(EditionsRepository);
  private readonly ui = inject(UiService);

  protected readonly editions = toSignal(
    toObservable(this.session.isAdmin).pipe(
      switchMap((admin) =>
        admin ? this.editionsRepo.watchAll().pipe(catchError(() => of([] as Edition[]))) : of([] as Edition[]),
      ),
    ),
    { initialValue: [] as Edition[] },
  );

  private readonly allSections: MenuSection[] = [
    {
      title: null,
      items: [
        { label: 'Accueil', icon: 'home-outline', url: '/app/home' },
        { label: 'Calendrier', icon: 'calendar-outline', url: '/app/calendar' },
        { label: 'Notifications', icon: 'notifications-outline', url: '/app/inbox', badge: () => this.inbox.unread() },
      ],
    },
    {
      title: 'Mon Challenge',
      items: [
        { label: 'Mon équipe', icon: 'people-outline', url: '/app/team', roles: ['student'] },
        { label: 'Rendez-vous experts', icon: 'time-outline', url: '/app/slots', roles: ['student'] },
        { label: 'Mes créneaux', icon: 'time-outline', url: '/app/slots', roles: ['expert'] },
        { label: 'Encadrement', icon: 'school-outline', url: '/app/supervision', roles: ['supervisor'] },
        { label: 'Mes évaluations', icon: 'clipboard-outline', url: '/app/evaluations', roles: ['evaluator'] },
      ],
    },
    {
      title: 'Backoffice',
      roles: STAFF,
      items: [
        { label: 'Tableau de bord', icon: 'speedometer-outline', url: '/app/admin/dashboard' },
        { label: 'Personnes', icon: 'person-outline', url: '/app/admin/people' },
        { label: 'Équipes', icon: 'people-outline', url: '/app/admin/teams' },
        { label: 'Ateliers', icon: 'calendar-outline', url: '/app/admin/workshops' },
        { label: 'Présences', icon: 'checkmark-circle-outline', url: '/app/admin/attendance' },
        { label: 'Créneaux & rendez-vous', icon: 'time-outline', url: '/app/admin/slots' },
        { label: 'Évaluations', icon: 'clipboard-outline', url: '/app/admin/evaluations' },
        { label: 'Résultats', icon: 'trophy-outline', url: '/app/admin/results' },
        { label: 'Diffusion', icon: 'megaphone-outline', url: '/app/admin/broadcast' },
        { label: 'Exports', icon: 'download-outline', url: '/app/admin/exports' },
        { label: 'Paramètres de l’édition', icon: 'settings-outline', url: '/app/admin/settings' },
        { label: 'Journal d’audit', icon: 'list-outline', url: '/app/admin/audit' },
        { label: 'Éditions', icon: 'layers-outline', url: '/app/admin/editions', roles: ['admin'] },
        { label: 'Administrateurs', icon: 'shield-checkmark-outline', url: '/app/admin/admins', roles: ['admin'] },
      ],
    },
    {
      title: 'Compte',
      items: [{ label: 'Profil et notifications', icon: 'person-outline', url: '/app/profile' }],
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

  protected async switchEdition(editionId: string): Promise<void> {
    if (editionId && editionId !== this.session.editionId()) await this.session.switchEdition(editionId);
  }

  protected async signOut(): Promise<void> {
    const ok = await this.ui.confirm({ header: 'Se déconnecter ?', confirmText: 'Déconnexion' });
    if (ok) await this.session.signOut();
  }
}
