import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';

import { SessionService } from '../../core/session/session.service';
import { IONIC } from '../../shared/ionic';

import { defaultGuide, GUIDES, type Guide, type GuideId, isGuideId } from './guides';

/**
 * Public: the user guides, one tab per audience. Opens on the guide of the
 * signed-in person's main role; /aide?guide=etudiant opens a given one, for
 * links in e-mails and on posters.
 */
@Component({
  selector: 'app-help',
  imports: [RouterLink, ...IONIC],
  template: `
    <ion-content class="help-content">
      <div class="help">
        <header class="help__band">
          <div class="help__band-inner">
            <a class="help__brand" [routerLink]="backUrl()">
              <img src="assets/brand/sesame-lockup-white.svg" alt="SESAME" width="86" height="36" />
            </a>
            <p class="help__eyebrow">Challenge d’Entreprendre</p>
            <h1 class="help__h1">Aide</h1>
            <p class="help__lead">Les guides de l’application, pour chaque participant.</p>

            <nav class="help__tabs" aria-label="Guides">
              @for (g of guides; track g.id) {
                <a
                  class="help__tab"
                  [class.help__tab--on]="g.id === guide().id"
                  [routerLink]="[]"
                  [queryParams]="{ guide: g.id }"
                  replaceUrl
                  [attr.aria-current]="g.id === guide().id ? 'page' : null"
                >
                  <ion-icon [name]="g.icon" aria-hidden="true" />
                  {{ g.label }}
                </a>
              }
            </nav>
          </div>
        </header>

        <div class="help__body">
          <article class="help__guide" [attr.aria-labelledby]="'guide-' + guide().id">
            <div class="help__head">
              <div>
                <h2 class="help__h2" [id]="'guide-' + guide().id">{{ guide().title }}</h2>
                <p class="help__summary">{{ guide().summary }}</p>
              </div>
              <ion-button class="help__print" fill="outline" size="small" (click)="print()">
                <ion-icon slot="start" name="print-outline" aria-hidden="true" />
                Imprimer ou PDF
              </ion-button>
            </div>

            <nav class="help__toc" aria-label="Sommaire">
              @for (t of guide().topics; track t.id; let i = $index) {
                <a [href]="'#' + t.id" (click)="jump($event, t.id)"
                  ><span class="help__toc-n">{{ i + 1 }}</span
                  >{{ t.title }}</a
                >
              }
            </nav>

            @for (t of guide().topics; track t.id; let i = $index) {
              <section class="help__topic" [id]="t.id" [attr.aria-labelledby]="t.id + '-title'">
                <h3 class="help__h3" [id]="t.id + '-title'">
                  <span class="help__topic-n" aria-hidden="true">{{ i + 1 }}</span>{{ t.title }}
                </h3>
                @if (t.intro) {
                  <p>{{ t.intro }}</p>
                }
                @if (t.steps) {
                  <ol class="help__steps">
                    @for (s of t.steps; track s) {
                      <li>{{ s }}</li>
                    }
                  </ol>
                }
                @if (t.points) {
                  <ul class="help__points">
                    @for (p of t.points; track p) {
                      <li>{{ p }}</li>
                    }
                  </ul>
                }
                @if (t.note) {
                  <p class="help__note">
                    <ion-icon name="information-circle-outline" aria-hidden="true" />
                    <span>{{ t.note }}</span>
                  </p>
                }
              </section>
            }
          </article>

          <footer class="help__foot">
            <p>
              Une question qui n’est pas ici ? Contactez la coordination du Challenge.
              <a routerLink="/confidentialite">Confidentialité</a>
            </p>
            <ion-button fill="clear" [routerLink]="backUrl()">
              <ion-icon slot="start" name="arrow-back-outline" aria-hidden="true" />
              {{ signedIn() ? 'Retour à l’application' : 'Retour à la connexion' }}
            </ion-button>
          </footer>
        </div>
      </div>
    </ion-content>
  `,
})
export class HelpPage {
  private readonly session = inject(SessionService);
  protected readonly guides = GUIDES;

  private readonly requested = toSignal(inject(ActivatedRoute).queryParamMap.pipe(map((q) => q.get('guide'))), {
    initialValue: null,
  });

  protected readonly signedIn = computed(() => this.session.status() === 'ready');
  protected readonly backUrl = computed(() => (this.signedIn() ? '/app/home' : '/auth/login'));

  protected readonly guide = computed<Guide>(() => {
    const asked = this.requested();
    const id: GuideId = isGuideId(asked) ? asked : defaultGuide(this.session.roles());
    return GUIDES.find((g) => g.id === id)!;
  });

  /** In-page links: ion-content scrolls, not the document, so the browser cannot jump by itself. */
  protected jump(event: Event, id: string): void {
    event.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  protected print(): void {
    window.print();
  }
}
