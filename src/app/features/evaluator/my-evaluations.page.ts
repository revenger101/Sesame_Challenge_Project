import { Component, computed, inject, signal } from '@angular/core';

import { EditionData, live } from '../../core/data/edition-data.service';
import { EVALUATION_STATUS_COLORS } from '../../core/i18n/fr';
import { SessionService } from '../../core/session/session.service';
import type { Evaluation } from '../../domain/models';
import { MeButtonComponent } from '../../shared/ds';
import { IONIC } from '../../shared/ionic';
import { SHARED_PIPES } from '../../shared/pipes';
import { StatusBannerComponent } from '../../shared/status-banner.component';
import { UI } from '../../shared/ui';

type Tab = 'todo' | 'done';

@Component({
  selector: 'app-my-evaluations',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Mes évaluations</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [value]="tab()" (ionChange)="tab.set($any($event.detail.value))">
          <ion-segment-button value="todo">À réaliser ({{ todo().length }})</ion-segment-button>
          <ion-segment-button value="done">Validées ({{ done().length }})</ion-segment-button>
        </ion-segment>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>
    <ion-content>
      <div class="page page--narrow">
        @if (session.isStaff()) {
          <div class="callout callout--info">
            Pour affecter les évaluateurs et suivre toutes les évaluations, ouvrez
            <a routerLink="/app/admin/evaluations">Backoffice › Évaluations</a>.
          </div>
        }
        @if (evaluations() === undefined) {
          <ion-skeleton-text animated style="height: 80px" />
        } @else {
          @let list = tab() === 'todo' ? todo() : done();
          @if (list.length === 0) {
            <div class="empty">
              <ion-icon name="clipboard-outline" />
              {{ tab() === 'todo' ? 'Aucune évaluation à réaliser.' : 'Aucune évaluation validée.' }}
            </div>
          } @else {
            <ion-list lines="full" class="panel ion-no-padding">
              @for (ev of list; track ev.id) {
                <ion-item [routerLink]="['/app/evaluations', ev.id]" detail>
                  @if (ev.scheduledAt; as at) {
                    <app-date-tile slot="start" [date]="at" />
                  } @else {
                    <ion-icon slot="start" name="hourglass-outline" aria-hidden="true" />
                  }
                  <div class="item-flex">
                    <ion-label class="ion-text-wrap">
                      <h3>{{ ev.teamName }}</h3>
                      <p>
                        {{ ev.scheduledAt ? (ev.scheduledAt | frDate: 'time') : 'Horaire à confirmer'
                        }}{{ ev.room ? ' · ' + ev.room : '' }} · {{ memberCount(ev) | counted: 'étudiant' }}
                      </p>
                      <p>{{ ev.stage | label: 'stage' }}</p>
                    </ion-label>
                    <div class="item-flex__side">
                      <ion-badge [color]="colors[ev.status]">{{ ev.status | label: 'evaluationStatus' }}</ion-badge>
                    </div>
                  </div>
                </ion-item>
              }
            </ion-list>
          }
        }
        <p class="muted small">
          Les notes sont enregistrées sur l’appareil même sans réseau, puis synchronisées automatiquement. Une
          évaluation validée est verrouillée.
        </p>
      </div>
    </ion-content>
  `,
})
export class MyEvaluationsPage {
  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  protected readonly colors = EVALUATION_STATUS_COLORS;
  protected readonly tab = signal<Tab>('todo');
  protected readonly evaluations = live(this.data.myEvaluations$);

  private readonly sorted = computed(() =>
    [...(this.evaluations() ?? [])].sort(
      (a, b) =>
        (a.scheduledAt?.getTime() ?? Infinity) - (b.scheduledAt?.getTime() ?? Infinity) ||
        a.teamName.localeCompare(b.teamName),
    ),
  );
  protected readonly todo = computed(() => this.sorted().filter((e) => !e.locked && e.status !== 'evaluator_absent'));
  protected readonly done = computed(() =>
    this.sorted()
      .filter((e) => e.locked)
      .reverse(),
  );

  protected memberCount(ev: Evaluation): number {
    return Object.keys(ev.members).length;
  }
}
