import { Component, computed, inject, signal } from '@angular/core';

import { EditionData, live } from '../../core/data/edition-data.service';
import { SessionService } from '../../core/session/session.service';
import type { Evaluation } from '../../domain/models';
import { clock } from '../../shared/clock';
import { MeButtonComponent } from '../../shared/ds';
import { capitalize, daysBetween, groupByDay, lowerDay } from '../../shared/format';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

import { evaluationBadge } from './evaluation-badge';

type Tab = 'todo' | 'done';

interface DayGroup {
  key: string;
  title: string;
  /** Shown in the heading when every passage of the day is in the same room. */
  room: string;
  items: Evaluation[];
}

@Component({
  selector: 'app-my-evaluations',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Évaluations</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>
    <ion-content>
      <div class="page page--narrow">
        @if (session.isStaff()) {
          <p class="ds-note" style="margin-top: 0">
            <ion-icon name="information-circle-outline" aria-hidden="true" />
            <span
              >Pour affecter les évaluateurs et suivre toutes les évaluations :
              <a routerLink="/app/admin/evaluations">Backoffice › Évaluations</a>.</span
            >
          </p>
        }
        @if (evaluations() === undefined) {
          <ion-skeleton-text animated style="height: 120px; border-radius: 18px" />
        } @else {
          <p class="ds-lead">{{ done().length | counted: 'validée' }} sur {{ countable().length }}</p>
          <div class="ds-seg" role="tablist" aria-label="Évaluations">
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'todo'" (click)="tab.set('todo')">
              À noter · {{ todo().length }}
            </button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'done'" (click)="tab.set('done')">
              Validées · {{ done().length }}
            </button>
          </div>

          @if (groups().length === 0) {
            <div class="ds-card ds-empty">
              <div class="ds-empty__ill"><ion-icon name="clipboard-outline" aria-hidden="true" /></div>
              @if (tab() === 'todo') {
                <h3>Rien à noter</h3>
                <p>
                  {{
                    countable().length
                      ? 'Toutes vos évaluations sont validées. Merci !'
                      : 'La coordination vous affecte les passages à évaluer. Ils apparaîtront ici.'
                  }}
                </p>
              } @else {
                <h3>Aucune évaluation validée</h3>
                <p>Les grilles validées apparaissent ici, avec leur résumé.</p>
              }
            </div>
          }

          @for (g of groups(); track g.key) {
            <h2 class="ds-sec ds-sec--day">
              {{ g.title }}
              @if (g.room) {
                <span>{{ g.room }}</span>
              }
            </h2>
            <ul class="ds-list">
              @for (ev of g.items; track ev.id) {
                <li>
                  <a class="ds-row" [routerLink]="['/app/evaluations', ev.id]">
                    <span class="ds-ev__time">
                      @if (ev.scheduledAt; as at) {
                        <strong>{{ at | frDate: 'time' }}</strong>
                      } @else {
                        <strong>—</strong>
                      }
                    </span>
                    <span class="ds-row__main">
                      <span class="ds-row__title">{{ ev.teamName }}</span>
                      <span class="ds-row__sub"
                        >{{ ev.stage | label: 'stage' }} · {{ memberCount(ev) | counted: 'étudiant'
                        }}{{ ev.room && !g.room ? ' · ' + ev.room : '' }}</span
                      >
                    </span>
                    @let b = badge(ev);
                    <span [class]="b.cls">{{ b.label }}</span>
                  </a>
                </li>
              }
            </ul>
          }

          <p class="ds-note">
            <ion-icon name="cloud-offline-outline" aria-hidden="true" />
            Fonctionne sans réseau : les notes partent dès que la connexion revient.
          </p>
        }
      </div>
    </ion-content>
  `,
})
export class MyEvaluationsPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly now = clock();
  protected readonly tab = signal<Tab>('todo');
  protected readonly evaluations = live(this.data.myEvaluations$);
  protected readonly badge = evaluationBadge;

  private readonly sorted = computed(() =>
    [...(this.evaluations() ?? [])].sort(
      (a, b) =>
        (a.scheduledAt?.getTime() ?? Infinity) - (b.scheduledAt?.getTime() ?? Infinity) ||
        a.teamName.localeCompare(b.teamName),
    ),
  );
  /** Passages the evaluator is expected to grade (a passage they were excused from is left out). */
  protected readonly countable = computed(() => this.sorted().filter((e) => e.status !== 'evaluator_absent'));
  protected readonly todo = computed(() => this.countable().filter((e) => !e.locked));
  protected readonly done = computed(() =>
    this.countable()
      .filter((e) => e.locked)
      .reverse(),
  );

  protected readonly groups = computed<DayGroup[]>(() => {
    const list = this.tab() === 'todo' ? this.todo() : this.done();
    const now = this.now();
    const dated = list.filter((e) => e.scheduledAt);
    const out: DayGroup[] = groupByDay(dated, (e) => e.scheduledAt!).map((d) => {
      const n = daysBetween(d.day, now);
      const rooms = new Set(d.items.map((e) => e.room));
      return {
        key: String(d.day.getTime()),
        title: n === 0 ? 'Aujourd’hui' : n === 1 ? 'Demain' : capitalize(lowerDay(d.day)),
        room: rooms.size === 1 ? [...rooms][0] : '',
        items: d.items,
      };
    });
    if (this.tab() === 'done') out.reverse();
    const undated = list.filter((e) => !e.scheduledAt);
    if (undated.length) out.push({ key: 'none', title: 'Horaire à confirmer', room: '', items: undated });
    return out;
  });

  protected memberCount(ev: Evaluation): number {
    return Object.keys(ev.members).length;
  }
}
