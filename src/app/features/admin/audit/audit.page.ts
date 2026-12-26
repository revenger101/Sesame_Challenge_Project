import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, of, startWith, switchMap } from 'rxjs';

import { EditionsRepository } from '../../../core/data/editions.repository';
import { auditSheet } from '../../../core/export/export-sheets';
import { ExportService, stamp } from '../../../core/export/export.service';
import { AUDIT_ACTION_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import type { AuditEntry } from '../../../domain/models';
import { normalizeKey } from '../../../domain/roster-import';
import { MeButtonComponent } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

/** Readable names of the audited actions (by prefix). */
const ACTION_GROUPS: Record<string, string> = {
  edition: 'Édition et paramètres',
  person: 'Personnes',
  roster: 'Personnes',
  team: 'Équipes',
  invitation: 'Invitations',
  workshop: 'Ateliers',
  booking: 'Rendez-vous',
  evaluation: 'Évaluations',
  results: 'Résultats',
  notification: 'Diffusions',
};

const PAGE = 200;

@Component({
  selector: 'app-audit',
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  styles: `
    .entry {
      padding: 10px 0;
    }
    .diff {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
      gap: 10px;
      margin-top: 10px;
    }
    .diff strong {
      font-size: 0.82rem;
      color: var(--ink-700);
    }
    pre {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      font-size: 0.78rem;
      line-height: 1.5;
      color: var(--ink-800);
      margin: 4px 0 0;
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
        <ion-title>Journal d’audit</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="exportExcel()" title="Exporter en Excel" aria-label="Exporter en Excel"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
        </ion-buttons>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page stack">
        <div class="filters">
          <ion-searchbar
            placeholder="Auteur, action, motif…"
            [debounce]="200"
            [value]="search()"
            (ionInput)="search.set($event.detail.value ?? '')"
          />
          <ion-select
            label="Domaine"
            interface="popover"
            [value]="group()"
            (ionChange)="group.set($event.detail.value)"
          >
            <ion-select-option value="">Tous</ion-select-option>
            @for (g of groupOptions; track g) {
              <ion-select-option [value]="g">{{ g }}</ion-select-option>
            }
          </ion-select>
          <ion-toggle [checked]="withReason()" (ionChange)="withReason.set($event.detail.checked)"
            >Avec motif seulement</ion-toggle
          >
          <span class="filters__count" [class.is-loading]="entries() === undefined"
            >{{ filtered().length === (entries() ?? []).length ? '' : filtered().length + ' / '
            }}{{ (entries() ?? []).length | counted: 'entrée' }}</span
          >
        </div>

        @if (entries() === undefined) {
          <ion-progress-bar type="indeterminate" />
        } @else if (filtered().length === 0) {
          <div class="empty"><ion-icon name="shield-checkmark-outline" />Aucune entrée.</div>
        } @else {
          <ion-list lines="full" class="panel ion-no-padding">
            @for (a of filtered(); track a.id) {
              <ion-item
                button
                [detail]="true"
                [detailIcon]="open().has(a.id) ? 'chevron-up-outline' : 'chevron-down-outline'"
                (click)="toggle(a.id)"
              >
                <ion-label class="ion-text-wrap entry">
                  <h3>{{ actionText(a) }}</h3>
                  <p class="break">{{ a.at | frDate }} · {{ a.actorEmail }}</p>
                  @if (a.reason) {
                    <p class="row-text">Motif : {{ a.reason }}</p>
                  }
                  @if (open().has(a.id)) {
                    <p class="small break">{{ a.action }} · {{ a.path }}</p>
                    <div class="diff">
                      <div>
                        <strong>Avant</strong>
                        <pre>{{ pretty(a.before) }}</pre>
                      </div>
                      <div>
                        <strong>Après</strong>
                        <pre>{{ pretty(a.after) }}</pre>
                      </div>
                    </div>
                  }
                </ion-label>
              </ion-item>
            }
          </ion-list>
          @if ((entries() ?? []).length >= max()) {
            <div class="form-actions">
              <ion-button fill="outline" (click)="max.set(max() + page)">Charger plus</ion-button>
            </div>
          }
        }
      </div>
    </ion-content>
  `,
})
export class AuditPage {
  private readonly session = inject(SessionService);
  private readonly repo = inject(EditionsRepository);
  private readonly exporter = inject(ExportService);
  private readonly ui = inject(UiService);

  protected readonly page = PAGE;
  protected readonly groupOptions = [...new Set(Object.values(ACTION_GROUPS)), 'Autres'];
  protected readonly search = signal('');
  protected readonly group = signal('');
  protected readonly withReason = signal(false);
  protected readonly max = signal(PAGE);
  protected readonly open = signal<ReadonlySet<string>>(new Set());

  private readonly key = computed(() => ({ eid: this.session.editionId(), max: this.max() }));
  protected readonly entries = toSignal(
    toObservable(this.key).pipe(
      switchMap(({ eid, max }) =>
        eid
          ? this.repo.watchAudit(eid, max).pipe(
              startWith(undefined),
              catchError((err) => {
                void this.ui.error(err);
                return of([] as AuditEntry[]);
              }),
            )
          : of([] as AuditEntry[]),
      ),
    ),
    { initialValue: undefined },
  );

  protected groupOf(a: AuditEntry): string {
    return ACTION_GROUPS[a.action.split('.')[0]] ?? 'Autres';
  }

  protected actionText(a: AuditEntry): string {
    return AUDIT_ACTION_LABELS[a.action] ?? a.action;
  }

  protected readonly filtered = computed(() => {
    const q = normalizeKey(this.search());
    const group = this.group();
    const withReason = this.withReason();
    return (this.entries() ?? []).filter(
      (a) =>
        (!group || this.groupOf(a) === group) &&
        (!withReason || !!a.reason) &&
        (!q || normalizeKey(`${this.actionText(a)}${a.action}${a.actorEmail}${a.reason ?? ''}${a.path}`).includes(q)),
    );
  });

  protected toggle(id: string): void {
    this.open.update((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  protected pretty(value: unknown): string {
    if (value === null || value === undefined) return '—';
    // The replacer receives dates already turned into ISO strings: read the raw value from the holder.
    return JSON.stringify(
      value,
      function (this: Record<string, unknown>, key: string, v: unknown) {
        const raw = this[key];
        return raw instanceof Date ? raw.toLocaleString('fr-FR') : v;
      },
      2,
    );
  }

  protected async exportExcel(): Promise<void> {
    const eid = this.session.editionId();
    if (!eid) return;
    await this.ui.busy(
      async () => this.exporter.excel(`journal-${eid}-${stamp()}`, [auditSheet(await this.repo.getAudit(eid, 5000))]),
      {
        message: 'Préparation du fichier…',
      },
    );
  }
}
