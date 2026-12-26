import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, of, startWith, switchMap } from 'rxjs';

import { EditionsRepository } from '../../../core/data/editions.repository';
import { auditSheet } from '../../../core/export/export-sheets';
import { ExportService, stamp } from '../../../core/export/export.service';
import { AUDIT_ACTION_LABELS, PHASE_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import type { AuditEntry } from '../../../domain/models';
import { normalizeKey } from '../../../domain/roster-import';
import { DS } from '../../../shared/ds';
import { daysBetween, formatDate, groupByDay } from '../../../shared/format';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';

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

/** « Leila a changé la phase »: the verb after the author's first name. */
const SENTENCES: Record<string, string> = {
  'edition.create': 'a créé l’édition',
  'edition.update': 'a modifié les paramètres',
  'edition.phase': 'a changé la phase',
  'edition.booking': 'a ouvert ou fermé les réservations',
  'edition.archive': 'a archivé l’édition',
  'edition.unarchive': 'a désarchivé l’édition',
  'roster.create': 'a ajouté une personne',
  'roster.roles': 'a modifié une personne',
  'roster.delete': 'a retiré une personne',
  'roster.import': 'a importé une liste',
  'team.create': 'a créé une équipe',
  'team.update': 'a modifié une équipe',
  'team.delete': 'a supprimé une équipe',
  'team.autoAssign': 'a lancé l’affectation automatique',
  'team.member.add': 'a ajouté un membre',
  'team.member.move': 'a changé un membre d’équipe',
  'team.member.remove': 'a retiré un membre',
  'workshop.create': 'a créé une activité',
  'workshop.update': 'a modifié une activité',
  'workshop.delete': 'a supprimé une activité',
  'booking.move': 'a déplacé un rendez-vous',
  'booking.cancel': 'a annulé un rendez-vous',
  'evaluation.assign': 'a affecté des évaluateurs',
  'evaluation.unassign': 'a retiré un évaluateur',
  'evaluation.schedule': 'a replanifié une évaluation',
  'evaluation.status': 'a changé le statut d’une évaluation',
  'evaluation.correct': 'a corrigé des notes',
  'evaluation.reopen': 'a rouvert une évaluation',
  'evaluation.syncMembers': 'a mis à jour les membres d’une évaluation',
  'results.publish': 'a publié les résultats',
  'notification.broadcast': 'a diffusé un message',
};

const isPlain = (v: unknown): v is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof v);

@Component({
  selector: 'app-audit',
  imports: [...DS, ...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  styles: `
    .diff {
      display: grid;
      text-align: left;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
      gap: 10px;
      margin-top: 10px;
    }
    .diff > span {
      display: block;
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
        <app-plus-back />
        <ion-title>Journal</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="exportExcel()" aria-label="Exporter le journal en Excel"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
          <app-me-button />
        </ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        <p class="ds-lead">Qui a modifié quoi</p>
        <ion-searchbar
          class="ds-search"
          placeholder="Auteur, action, motif"
          aria-label="Chercher dans le journal"
          [debounce]="200"
          [value]="search()"
          (ionInput)="search.set($event.detail.value ?? '')"
        />
        <div class="ds-chips" role="group" aria-label="Filtrer le journal">
          <button
            type="button"
            class="ds-chip"
            [attr.aria-pressed]="!group() && !withReason()"
            (click)="group.set(''); withReason.set(false)"
          >
            Tout
          </button>
          @for (g of groupOptions; track g) {
            <button
              type="button"
              class="ds-chip"
              [attr.aria-pressed]="group() === g"
              (click)="group.set(group() === g ? '' : g)"
            >
              {{ g }}
            </button>
          }
          <button
            type="button"
            class="ds-chip"
            [attr.aria-pressed]="withReason()"
            (click)="withReason.set(!withReason())"
          >
            Avec motif
          </button>
        </div>

        @if (entries() === undefined) {
          <ion-skeleton-text animated style="height: 200px; border-radius: 18px" />
        } @else if (filtered().length === 0) {
          <div class="ds-card ds-empty">
            <div class="ds-empty__ill"><ion-icon name="shield-checkmark-outline" aria-hidden="true" /></div>
            @if (search().trim() || group() || withReason()) {
              <h3>Aucune entrée</h3>
              <p>Changez la recherche ou le filtre.</p>
            } @else {
              <h3>Aucune modification</h3>
              <p>Les changements faits par la coordination apparaîtront ici.</p>
            }
          </div>
        } @else {
          @for (day of days(); track day.day.getTime()) {
            <h2 class="ds-sec ds-sec--day">{{ dayTitle(day.day) }}</h2>
            <ul class="ds-list">
              @for (a of day.items; track a.id) {
                <li>
                  <button
                    type="button"
                    class="ds-row ds-row--top"
                    [attr.aria-expanded]="open().has(a.id)"
                    (click)="toggle(a.id)"
                  >
                    <app-avatar [name]="actorName(a)" />
                    <span class="ds-row__main">
                      <span class="ds-row__title">{{ sentence(a) }}</span>
                      @if (change(a); as c) {
                        <span class="ds-row__sub">{{ c }}</span>
                      }
                      @if (a.reason) {
                        <span class="ds-row__sub ds-warn-text">Motif : {{ a.reason }}</span>
                      }
                      @if (open().has(a.id)) {
                        <span class="ds-row__sub break">{{ a.actorEmail }} · {{ a.action }} · {{ a.path }}</span>
                        <span class="diff">
                          <span>
                            <strong>Avant</strong>
                            <pre>{{ pretty(a.before) }}</pre>
                          </span>
                          <span>
                            <strong>Après</strong>
                            <pre>{{ pretty(a.after) }}</pre>
                          </span>
                        </span>
                      }
                    </span>
                    <span class="ds-row__end-line ds-small ds-muted">{{ a.at | frDate: 'time' }}</span>
                  </button>
                </li>
              }
            </ul>
          }
          @if ((entries() ?? []).length >= max()) {
            <ion-button class="ds-block" expand="block" fill="outline" (click)="max.set(max() + page)"
              >Charger plus</ion-button
            >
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

  /** Newest first: days and entries of each day. */
  protected readonly days = computed(() =>
    groupByDay(this.filtered(), (a) => a.at ?? new Date(0))
      .reverse()
      .map((d) => ({ ...d, items: [...d.items].reverse() })),
  );

  protected dayTitle(day: Date): string {
    const d = daysBetween(day, new Date());
    return d === 0 ? 'Aujourd’hui' : d === -1 ? 'Hier' : formatDate(day, 'day');
  }

  /** First name from the address (leila.chaabane@… → Leila). */
  protected actorName(a: AuditEntry): string {
    const first = a.actorEmail.split('@')[0]?.split(/[._-]/)[0] ?? '';
    return first ? first[0]!.toUpperCase() + first.slice(1) : a.actorEmail;
  }

  protected sentence(a: AuditEntry): string {
    return `${this.actorName(a)} ${SENTENCES[a.action] ?? '· ' + this.actionText(a)}`;
  }

  /** « Préparation → Inscriptions ouvertes », or the name of what changed. */
  protected change(a: AuditEntry): string {
    const before = (a.before ?? {}) as Record<string, unknown>;
    const after = (a.after ?? {}) as Record<string, unknown>;
    if (typeof after !== 'object' || after === null) return '';
    const label = (k: string, v: unknown) =>
      k === 'phase' && typeof v === 'string' ? (PHASE_LABELS[v as keyof typeof PHASE_LABELS] ?? v) : String(v);
    for (const k of Object.keys(after)) {
      const b = before[k];
      const v = after[k];
      if (isPlain(v) && isPlain(b) && b !== v) return `${label(k, b)} → ${label(k, v)}`;
    }
    for (const k of ['title', 'name', 'teamName', 'email', 'fileName']) {
      const v = after[k] ?? before[k];
      if (isPlain(v)) return String(v);
    }
    if (isPlain(after['recipients'])) return `${after['recipients']} destinataire(s)`;
    return '';
  }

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
