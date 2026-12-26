import { Component, inject, signal } from '@angular/core';

import { ErrorReportsRepository } from '../../../core/data/error-reports.repository';
import { UiService } from '../../../core/ui/ui.service';
import { APP_VERSION } from '../../../core/version';
import type { ErrorGroup, ErrorReport } from '../../../domain/error-report';
import { MeButtonComponent } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

@Component({
  selector: 'app-errors',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  styles: `
    .entry {
      padding: 10px 0;
    }
    dl {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 4px 14px;
      margin: 12px 0;
      font-size: 0.86rem;
    }
    dt {
      color: var(--app-text-muted);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    pre {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      font-size: 0.78rem;
      line-height: 1.5;
      margin: 0;
      padding: 10px 12px;
      max-height: 280px;
      overflow: auto;
      border-radius: 8px;
      background: var(--ink-50);
      border: 1px solid var(--ink-100);
    }
  `,
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Erreurs signalées</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page stack">
        <p class="hint">
          Incidents techniques rencontrés par les utilisateurs, envoyés automatiquement et regroupés par problème. Ils
          sont supprimés au bout de 30 jours. Version de l’application : {{ version }}.
        </p>
        @if (repo.groups(); as groups) {
          @if (groups.length === 0) {
            <div class="empty"><ion-icon name="checkmark-circle-outline" />Aucune erreur signalée.</div>
          } @else {
            <ion-list lines="full" class="panel ion-no-padding">
              @for (g of groups; track g.key) {
                <ion-item
                  button
                  [detail]="true"
                  [detailIcon]="open() === g.key ? 'chevron-up-outline' : 'chevron-down-outline'"
                  (click)="open.set(open() === g.key ? null : g.key)"
                >
                  <ion-label class="ion-text-wrap entry">
                    <h3 class="break">{{ g.latest.message }}</h3>
                    <p>
                      {{ g.reports.length }} fois · {{ g.people | counted: 'personne' }} · dernière fois le
                      {{ g.latest.createdAt | frDate }}
                    </p>
                  </ion-label>
                </ion-item>
                @if (open() === g.key) {
                  <div class="ion-padding">
                    <dl>
                      <dt>Pages</dt>
                      <dd>{{ g.pages.join(', ') }}</dd>
                      <dt>Dernière personne</dt>
                      <dd>{{ g.latest.actorEmail }}</dd>
                      <dt>Appareil</dt>
                      <dd>{{ g.latest.platform }} · {{ g.latest.userAgent }}</dd>
                      <dt>Version</dt>
                      <dd>{{ g.latest.version }}</dd>
                      @if (g.latest.code) {
                        <dt>Code</dt>
                        <dd>{{ g.latest.code }}</dd>
                      }
                    </dl>
                    @if (g.latest.stack) {
                      <pre>{{ g.latest.stack }}</pre>
                    }
                    <div class="form-actions">
                      <ion-button fill="outline" (click)="copy(g.latest)">Copier le détail</ion-button>
                      <ion-button (click)="resolve(g)">Marquer comme réglée</ion-button>
                    </div>
                  </div>
                }
              }
            </ion-list>
          }
        } @else {
          <ion-progress-bar type="indeterminate" />
        }
      </div>
    </ion-content>
  `,
})
export class ErrorsPage {
  protected readonly repo = inject(ErrorReportsRepository);
  private readonly ui = inject(UiService);
  protected readonly version = APP_VERSION;
  protected readonly open = signal<string | null>(null);

  /** For the developer: everything but the person's address. */
  protected async copy(r: ErrorReport): Promise<void> {
    const text = [
      r.message,
      `page : ${r.page}`,
      `version : ${r.version}`,
      `appareil : ${r.platform}, ${r.userAgent}`,
      ...(r.code ? [`code : ${r.code}`] : []),
      '',
      r.stack,
    ].join('\n');
    await this.ui.busy(() => navigator.clipboard.writeText(text), { success: 'Détail copié.' });
  }

  protected async resolve(g: ErrorGroup): Promise<void> {
    const ok = await this.ui.confirm({
      header: 'Marquer comme réglée ?',
      message: 'Ces signalements seront supprimés. Si le problème revient, il réapparaîtra ici.',
      confirmText: 'Supprimer',
    });
    if (ok) await this.ui.busy(() => this.repo.remove(g), { success: 'Signalements supprimés.' });
  }
}
