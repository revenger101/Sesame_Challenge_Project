import { Component, computed, inject, signal } from '@angular/core';

import { ErrorReportsRepository } from '../../../core/data/error-reports.repository';
import { UiService } from '../../../core/ui/ui.service';
import { APP_VERSION } from '../../../core/version';
import type { ErrorGroup, ErrorReport } from '../../../domain/error-report';
import { DS } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

@Component({
  selector: 'app-errors',
  imports: [...DS, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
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
        <app-plus-back />
        <ion-title>Erreurs signalées</ion-title>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        @if (repo.groups(); as groups) {
          <p class="ds-lead">{{ groups.length | counted: 'problème' }} · 30 derniers jours</p>
          @if (groups.length === 0) {
            <div class="ds-card ds-empty">
              <div class="ds-empty__ill"><ion-icon name="checkmark-circle-outline" aria-hidden="true" /></div>
              <h3>Aucune erreur signalée</h3>
              <p>Tout fonctionne pour les utilisateurs.</p>
            </div>
          } @else {
            <ul class="ds-list">
              @for (g of groups; track g.key) {
                <li>
                  <button type="button" class="ds-row ds-row--top" (click)="open.set(g.key)">
                    <span class="ds-row__icon ds-row__icon--danger"
                      ><ion-icon name="alert-circle-outline" aria-hidden="true"
                    /></span>
                    <span class="ds-row__main">
                      <span class="ds-row__title break">{{ g.latest.message }}</span>
                      <span class="ds-row__sub"
                        >{{ g.reports.length }} fois · {{ g.people | counted: 'personne' }} ·
                        {{ g.latest.platform }}</span
                      >
                      <span class="ds-row__sub ds-mono"
                        >{{ g.latest.code ? g.latest.code + ' · ' : '' }}v{{ g.latest.version }}</span
                      >
                    </span>
                    <span class="ds-row__end-line ds-small ds-muted">{{
                      g.latest.createdAt | frDate: 'dayShort'
                    }}</span>
                  </button>
                </li>
              }
            </ul>
          }
          <p class="ds-note">
            <ion-icon name="information-circle-outline" aria-hidden="true" />
            Envoyées automatiquement par l’application. Touchez une erreur pour copier le détail ou la marquer réglée.
            @if (version !== 'local') {
              Version actuelle : {{ version }}.
            }
          </p>

          <ion-modal
            class="ds-sheet"
            [isOpen]="!!openGroup()"
            [initialBreakpoint]="1"
            [breakpoints]="[0, 1]"
            (didDismiss)="open.set(null)"
          >
            <ng-template>
              @if (openGroup(); as g) {
                <div class="ds-sheet__body">
                  <span class="ds-label">{{ g.reports.length }} fois · {{ g.people | counted: 'personne' }}</span>
                  <h2 class="break">{{ g.latest.message }}</h2>
                  <div class="ds-list ds-block">
                    @if (g.latest.code) {
                      <dl class="ds-field ds-field--row">
                        <dt>Code</dt>
                        <dd class="ds-mono">{{ g.latest.code }}</dd>
                      </dl>
                    }
                    <dl class="ds-field ds-field--row">
                      <dt>Version</dt>
                      <dd>{{ g.latest.version }}</dd>
                    </dl>
                    <dl class="ds-field ds-field--row">
                      <dt>Dernière fois</dt>
                      <dd>{{ g.latest.createdAt | frDate }}</dd>
                    </dl>
                    <dl class="ds-field">
                      <dt>Pages</dt>
                      <dd class="break">{{ g.pages.join(', ') }}</dd>
                    </dl>
                    <dl class="ds-field">
                      <dt>Dernière personne</dt>
                      <dd class="break">{{ g.latest.actorEmail }}</dd>
                    </dl>
                    <dl class="ds-field">
                      <dt>Appareil</dt>
                      <dd class="break">{{ g.latest.platform }} · {{ g.latest.userAgent }}</dd>
                    </dl>
                  </div>
                  @if (g.latest.stack) {
                    <pre class="ds-pre">{{ g.latest.stack }}</pre>
                  }
                  <div class="ds-actions ds-block">
                    <ion-button fill="outline" (click)="copy(g.latest)">Copier le détail</ion-button>
                    <ion-button (click)="resolveAndClose(g)">Marquer comme réglée</ion-button>
                  </div>
                </div>
              }
            </ng-template>
          </ion-modal>
        } @else {
          <ion-skeleton-text animated style="height: 120px; border-radius: 18px" />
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
  protected readonly openGroup = computed(() => this.repo.groups()?.find((g) => g.key === this.open()) ?? null);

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

  protected async resolveAndClose(g: ErrorGroup): Promise<void> {
    this.open.set(null);
    await this.resolve(g);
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
