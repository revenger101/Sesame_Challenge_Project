import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { IONIC } from '../../shared/ionic';
import { AuthLayoutComponent } from '../auth/auth-layout.component';

/** Shown under the title: change it with every change of substance. */
const UPDATED_ON = '15 décembre 2026';

interface Section {
  id: string;
  title: string;
  paragraphs?: readonly string[];
  items?: readonly string[];
}

/**
 * What the app stores and why. Keep it true to the code: firestore.rules (who
 * reads what), scripts/notify-job.ts (30-day clean-up), backup.yml (90 days),
 * firebase.json (database location).
 */
const SECTIONS: readonly Section[] = [
  {
    id: 'responsable',
    title: 'Qui est responsable',
    paragraphs: [
      'L’Université SESAME, par la coordination du Challenge d’Entreprendre. L’application sert uniquement à organiser le Challenge.',
    ],
  },
  {
    id: 'donnees',
    title: 'Les données utilisées',
    items: [
      'Identité : nom, prénom, adresse e-mail de l’université, filière et rôle dans le Challenge. Avec Google, le nom affiché du compte.',
      'Challenge : équipe, fiche projet, invitations, rendez-vous avec les experts, présences aux ateliers, évaluations, notes et résultats.',
      'Notifications : les messages reçus, la date de dernière lecture et l’identifiant technique de chaque appareil qui reçoit les notifications.',
      'Technique : la date de dernière connexion et, si l’application rencontre une erreur, un rapport (message d’erreur, page, version, type d’appareil et de navigateur).',
      'Historique : chaque correction d’une note déjà validée est enregistrée, avec son auteur et sa raison.',
    ],
    paragraphs: [
      'Le mot de passe n’est jamais visible, même par la coordination. L’application ne collecte ni position, ni contacts, ni photos. Elle n’affiche aucune publicité, ne suit pas votre navigation et ne vend aucune donnée.',
    ],
  },
  {
    id: 'pourquoi',
    title: 'Pourquoi',
    items: [
      'Former les équipes et organiser les ateliers et les rendez-vous.',
      'Évaluer les projets et calculer les notes et les prix.',
      'Vous prévenir des activités et des changements, dans l’application, par notification et par e-mail.',
      'Repérer et corriger les problèmes techniques.',
    ],
  },
  {
    id: 'acces',
    title: 'Qui peut les voir',
    items: [
      'Vous et les membres de votre équipe : l’équipe, sa fiche projet et ses rendez-vous.',
      'L’encadrant de l’équipe et ses évaluateurs : l’équipe qu’ils suivent ou évaluent.',
      'Chaque évaluateur : uniquement les évaluations qu’il a saisies.',
      'Les experts : les rendez-vous pris sur leurs créneaux.',
      'La coordination et les administrateurs : l’ensemble, y compris les notes et les résultats.',
    ],
    paragraphs: ['Les notes et les résultats ne sont jamais visibles par les autres étudiants.'],
  },
  {
    id: 'hebergement',
    title: 'Où elles sont stockées',
    paragraphs: [
      'Les données du Challenge sont enregistrées chez Google (Firebase), dans un centre de données situé en Europe (Belgique). Les comptes de connexion sont gérés par le service d’authentification de Google.',
      'Les notifications passent par les services de Google et, sur iPhone, d’Apple. Une sauvegarde chiffrée est faite chaque nuit.',
    ],
  },
  {
    id: 'duree',
    title: 'Combien de temps',
    items: [
      'Rapports d’erreur : 30 jours.',
      'Sauvegardes chiffrées : 90 jours.',
      'Identifiant d’un appareil : jusqu’à la déconnexion, ou jusqu’à ce qu’il ne reçoive plus les notifications.',
      'Données du Challenge : le temps de l’édition et de la délibération, puis selon les règles d’archivage des dossiers pédagogiques de l’Université SESAME.',
    ],
  },
  {
    id: 'appareil',
    title: 'Sur votre appareil',
    paragraphs: [
      'L’application garde votre connexion, une copie des données pour fonctionner sans réseau et vos préférences, comme les rappels. La déconnexion arrête les notifications de cet appareil et supprime ses rappels.',
    ],
  },
  {
    id: 'droits',
    title: 'Vos droits',
    paragraphs: [
      'Selon la loi organique n° 2004-63 du 27 juillet 2004, vous pouvez consulter vos données, les faire corriger et demander leur suppression. Adressez-vous à la coordination du Challenge.',
      'La coordination peut retirer votre accès et vos données personnelles. Les notes déjà validées font partie de votre dossier pédagogique et sont conservées.',
      'Si votre adresse n’est inscrite à aucune édition, vous pouvez supprimer vous-même votre compte depuis l’écran « Adresse non inscrite ».',
      'Vous pouvez aussi saisir l’Instance nationale de protection des données personnelles (INPDP).',
    ],
  },
];

/** Public: linked from the sign-in screens, the menu and, later, the store listing. */
@Component({
  selector: 'app-privacy',
  imports: [AuthLayoutComponent, RouterLink, ...IONIC],
  template: `
    <ion-content>
      <app-auth-layout>
        <div class="auth__icon"><ion-icon name="shield-checkmark-outline" aria-hidden="true" /></div>
        <h1 class="auth__h1">Confidentialité</h1>
        <p class="auth__sub">
          Comment l’application du Challenge d’Entreprendre utilise vos données.
          <span class="legal__date">Mise à jour : {{ updatedOn }}</span>
        </p>

        <section class="legal__brief" aria-labelledby="brief-title">
          <h2 id="brief-title">En bref</h2>
          <ul>
            @for (b of brief; track b.text) {
              <li><ion-icon [name]="b.icon" aria-hidden="true" />{{ b.text }}</li>
            }
          </ul>
        </section>

        <nav class="legal__toc" aria-label="Sommaire">
          @for (s of sections; track s.id) {
            <a [href]="'#' + s.id" (click)="jump($event, s.id)">{{ s.title }}</a>
          }
        </nav>

        @for (s of sections; track s.id) {
          <section class="legal__section" [id]="s.id" [attr.aria-labelledby]="s.id + '-title'">
            <h2 class="legal__h2" [id]="s.id + '-title'">{{ s.title }}</h2>
            @if (s.items) {
              <ul class="legal__list">
                @for (item of s.items; track item) {
                  <li>{{ item }}</li>
                }
              </ul>
            }
            @for (p of s.paragraphs ?? []; track p) {
              <p>{{ p }}</p>
            }
          </section>
        }

        <div class="auth__actions">
          <ion-button expand="block" fill="clear" routerLink="/app/home">
            <ion-icon slot="start" name="arrow-back-outline" aria-hidden="true" />
            Retour à l’application
          </ion-button>
        </div>
      </app-auth-layout>
    </ion-content>
  `,
})
export class PrivacyPage {
  protected readonly updatedOn = UPDATED_ON;
  protected readonly sections = SECTIONS;
  /** Three sentences taken from the sections below: keep them in step. */
  protected readonly brief = [
    { icon: 'shield-checkmark-outline', text: 'Vos données servent uniquement à organiser le Challenge.' },
    { icon: 'eye-off-outline', text: 'Les notes et les résultats ne sont jamais visibles par les autres étudiants.' },
    {
      icon: 'create-outline',
      text: 'Vous pouvez consulter vos données, les faire corriger et demander leur suppression.',
    },
  ];

  /** In-page links: ion-content scrolls, not the document, so the browser cannot jump by itself. */
  protected jump(event: Event, id: string): void {
    event.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
