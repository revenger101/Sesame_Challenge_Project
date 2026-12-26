import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';

import { SessionService } from '../../core/session/session.service';
import { IONIC } from '../../shared/ionic';

import { defaultGuide, GUIDES, type Guide, type GuideId, type GuideTopic, isGuideId } from './guides';

/** Lower case without accents: « équipe » finds « Équipe » and « equipe ». */
const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const topicText = (t: GuideTopic): string =>
  fold([t.title, t.intro, ...(t.steps ?? []), ...(t.points ?? []), t.note].filter(Boolean).join(' '));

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

            <ion-searchbar
              class="help__search"
              placeholder="Chercher : équipe, rendez-vous…"
              aria-label="Chercher dans les guides"
              [debounce]="150"
              [value]="query()"
              (ionInput)="query.set($any($event.detail.value) ?? '')"
            />
            @if (words().length > 0) {
              <p class="help__found" role="status">
                @if (shown().length === 0) {
                  Aucun sujet de ce guide ne parle de « {{ query().trim() }} ».
                } @else {
                  {{ shown().length }} sujet{{ shown().length > 1 ? 's' : '' }} sur {{ guide().topics.length }}.
                }
                @for (o of elsewhere(); track o.guide.id) {
                  <a [routerLink]="[]" [queryParams]="{ guide: o.guide.id }" replaceUrl
                    >{{ o.guide.label }} ({{ o.count }})</a
                  >
                }
              </p>
            }

            <nav class="help__toc" aria-label="Sommaire">
              @for (t of guide().topics; track t.id; let i = $index) {
                <a [href]="'#' + t.id" (click)="jump($event, t.id)"
                  ><span class="help__toc-n">{{ i + 1 }}</span
                  >{{ t.title }}</a
                >
              }
            </nav>

            @for (t of shown(); track t.id) {
              <section
                class="help__topic"
                [class.help__topic--closed]="!isOpen(t.id)"
                [id]="t.id"
                [attr.aria-labelledby]="t.id + '-title'"
              >
                <h3 class="help__h3" [id]="t.id + '-title'">
                  <button
                    type="button"
                    class="help__toggle"
                    [attr.aria-expanded]="isOpen(t.id)"
                    [attr.aria-controls]="t.id + '-body'"
                    (click)="toggle(t.id)"
                  >
                    <span class="help__topic-n" aria-hidden="true">{{ number(t) }}</span>
                    <span class="help__toggle-text">{{ t.title }}</span>
                    <ion-icon class="help__chevron" name="chevron-down-outline" aria-hidden="true" />
                  </button>
                </h3>
                <div class="help__topic-body" [id]="t.id + '-body'">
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
                </div>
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
  protected readonly query = signal('');
  /** Topics unfolded by a tap (phones; a computer shows every topic). */
  private readonly opened = signal<ReadonlySet<string>>(new Set());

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

  protected readonly words = computed(() => fold(this.query()).split(/\s+/).filter(Boolean));

  private matches(t: GuideTopic): boolean {
    const text = topicText(t);
    return this.words().every((w) => text.includes(w));
  }

  /** Topics of the open guide that match the search (all of them without a search). */
  protected readonly shown = computed(() =>
    this.words().length === 0 ? this.guide().topics : this.guide().topics.filter((t) => this.matches(t)),
  );

  /** The other guides that also answer the search. */
  protected readonly elsewhere = computed(() =>
    this.words().length === 0
      ? []
      : GUIDES.filter((g) => g.id !== this.guide().id)
          .map((g) => ({ guide: g, count: g.topics.filter((t) => this.matches(t)).length }))
          .filter((o) => o.count > 0),
  );

  protected number(t: GuideTopic): number {
    return this.guide().topics.indexOf(t) + 1;
  }

  /** A search unfolds what it finds. */
  protected isOpen(id: string): boolean {
    return this.words().length > 0 || this.opened().has(id);
  }

  protected toggle(id: string): void {
    const next = new Set(this.opened());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.opened.set(next);
  }

  /** In-page links: ion-content scrolls, not the document, so the browser cannot jump by itself. */
  protected jump(event: Event, id: string): void {
    event.preventDefault();
    this.opened.set(new Set([...this.opened(), id]));
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  protected print(): void {
    window.print();
  }
}
