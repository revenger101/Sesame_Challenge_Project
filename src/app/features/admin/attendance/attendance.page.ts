import { Component, computed, inject, signal } from '@angular/core';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { ExportService, stamp } from '../../../core/export/export.service';
import { ATTENDANCE_LABELS } from '../../../core/i18n/fr';
import { UiService } from '../../../core/ui/ui.service';
import { expectedStudents } from '../../../domain/audience';
import { attendanceId } from '../../../domain/ids';
import { fullName, type ActivityType, type AttendanceSheet, type AttendanceStatus } from '../../../domain/models';
import { ratio } from '../../../domain/stats';
import { clock } from '../../../shared/clock';
import { DS } from '../../../shared/ds';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';

interface ActivityRow {
  type: ActivityType;
  id: string;
  title: string;
  subtitle: string;
  start: Date;
  end: Date;
  expected: number;
  sheet: AttendanceSheet | null;
  /** Present or late, among the recorded students. */
  presentRate: number | null;
}

type Filter = 'toFill' | 'filled' | 'upcoming' | 'all';

@Component({
  selector: 'app-attendance',
  imports: [...DS, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <app-plus-back />
        <ion-title>Présences</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="exportExcel()" aria-label="Exporter les présences en Excel"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
          <app-me-button />
        </ion-buttons>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        <p class="ds-lead" [class.is-loading]="loading()">
          @if (averageRate() !== null) {
            Taux moyen : {{ averageRate() | pct }}
          } @else {
            Aucune feuille remplie pour le moment
          }
        </p>
        <div class="ds-seg" role="tablist" aria-label="Feuilles de présence">
          <button type="button" role="tab" [attr.aria-selected]="filter() === 'toFill'" (click)="filter.set('toFill')">
            À remplir · {{ counts().toFill }}
          </button>
          <button type="button" role="tab" [attr.aria-selected]="filter() === 'filled'" (click)="filter.set('filled')">
            Remplies · {{ counts().filled }}
          </button>
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="filter() === 'upcoming'"
            (click)="filter.set('upcoming')"
          >
            À venir · {{ counts().upcoming }}
          </button>
        </div>
        @if (loading()) {
          <ion-skeleton-text animated style="height: 160px; border-radius: 18px" />
        } @else if (visible().length === 0) {
          <div class="ds-card ds-empty">
            <div class="ds-empty__ill"><ion-icon name="checkmark-circle-outline" aria-hidden="true" /></div>
            <h3>{{ emptyText[filter()] }}</h3>
          </div>
        } @else {
          <ul class="ds-list">
            @for (a of visible(); track a.type + a.id) {
              <li>
                <a class="ds-ev" [attr.data-type]="a.type" [routerLink]="['/app/admin/attendance', a.type, a.id]">
                  <span class="ds-ev__bar" aria-hidden="true"></span>
                  <span class="ds-ev__time"
                    >{{ a.start | frDate: 'time' }}<small>{{ a.start | frDate: 'dayShort' }}</small></span
                  >
                  <span class="ds-ev__main">
                    <span class="ds-row__title">{{ a.title }}</span>
                    <span class="ds-row__sub"
                      >{{ a.subtitle }} · {{ a.expected }} attendu{{ a.expected > 1 ? 's' : '' }}</span
                    >
                  </span>
                  <span class="ds-ev__end">
                    @if (a.sheet) {
                      <span class="ds-badge ds-badge--ok">{{ a.presentRate | pct }}</span>
                    } @else if (a.start.getTime() > now().getTime()) {
                      <span class="ds-badge">À venir</span>
                    } @else {
                      <span class="ds-badge ds-badge--warn">À remplir</span>
                    }
                  </span>
                </a>
              </li>
            }
          </ul>
        }
        <p class="ds-note">
          <ion-icon name="information-circle-outline" aria-hidden="true" />
          Ateliers avec feuille de présence et rendez-vous experts. Le taux par étudiant est sur le Pilotage.
        </p>
      </div>
    </ion-content>
  `,
})
export class AttendancePage {
  private readonly data = inject(EditionData);
  private readonly exporter = inject(ExportService);
  private readonly ui = inject(UiService);
  protected readonly now = clock();

  private readonly workshops = live(this.data.workshops$);
  private readonly bookings = live(this.data.bookings$);
  private readonly sheets = live(this.data.attendance$);
  private readonly roster = live(this.data.roster$);
  private readonly teams = live(this.data.teams$);

  protected readonly filter = signal<Filter>('toFill');
  protected readonly emptyText: Record<Filter, string> = {
    toFill: 'Toutes les feuilles de présence sont remplies.',
    filled: 'Aucune feuille remplie pour le moment.',
    upcoming: 'Aucune activité à venir avec feuille de présence.',
    all: 'Aucune activité avec feuille de présence.',
  };
  protected readonly loading = computed(
    () =>
      this.workshops() === undefined ||
      this.bookings() === undefined ||
      this.sheets() === undefined ||
      this.roster() === undefined,
  );

  private readonly rows = computed<ActivityRow[]>(() => {
    const sheets = new Map((this.sheets() ?? []).map((s) => [s.id, s]));
    const roster = this.roster() ?? [];
    const people = new Map(roster.map((p) => [p.email, p]));
    const teams = new Map((this.teams() ?? []).map((t) => [t.id, t]));
    const row = (
      type: ActivityType,
      id: string,
      base: Omit<ActivityRow, 'type' | 'id' | 'sheet' | 'presentRate'>,
    ): ActivityRow => {
      const sheet = sheets.get(attendanceId(type, id)) ?? null;
      const records = sheet ? Object.values(sheet.records) : [];
      const present = records.filter((r) => r.status === 'present' || r.status === 'late').length;
      return { type, id, ...base, sheet, presentRate: sheet ? ratio(present, records.length) : null };
    };
    const workshops = (this.workshops() ?? [])
      .filter((w) => w.trackAttendance)
      .map((w) =>
        row('workshop', w.id, {
          title: w.title,
          subtitle: w.room || 'Salle à confirmer',
          start: w.start,
          end: w.end,
          expected: expectedStudents(w.audience, roster).length,
        }),
      );
    const bookings = (this.bookings() ?? []).map((b) =>
      row('booking', b.slotId, {
        title: `Rendez-vous expert — ${b.teamName}`,
        subtitle: `${fullName(people.get(b.expertEmail)) || b.expertEmail}${b.location ? ' · ' + b.location : ''}`,
        start: b.start,
        end: b.end,
        expected: Object.keys(teams.get(b.teamId)?.members ?? {}).length || (b.teamEmails?.length ?? 0),
      }),
    );
    return [...workshops, ...bookings].sort((a, b) => b.start.getTime() - a.start.getTime());
  });

  protected readonly counts = computed(() => {
    const now = this.now().getTime();
    const rows = this.rows();
    return {
      toFill: rows.filter((r) => !r.sheet && r.start.getTime() <= now).length,
      filled: rows.filter((r) => !!r.sheet).length,
      upcoming: rows.filter((r) => !r.sheet && r.start.getTime() > now).length,
    };
  });

  protected readonly visible = computed(() => {
    const now = this.now().getTime();
    const rows = this.rows();
    switch (this.filter()) {
      case 'toFill':
        return rows.filter((r) => !r.sheet && r.start.getTime() <= now);
      case 'filled':
        return rows.filter((r) => !!r.sheet);
      case 'upcoming':
        return rows.filter((r) => !r.sheet && r.start.getTime() > now).reverse();
      default:
        return rows;
    }
  });

  /** Present or late, over every recorded student of the filled sheets. */
  protected readonly averageRate = computed(() => {
    let present = 0;
    let recorded = 0;
    for (const sheet of this.sheets() ?? []) {
      for (const rec of Object.values(sheet.records)) {
        recorded += 1;
        if (rec.status === 'present' || rec.status === 'late') present += 1;
      }
    }
    return ratio(present, recorded);
  });

  protected recordedCount(sheet: AttendanceSheet): number {
    return Object.keys(sheet.records).length;
  }

  /** One row per student and activity, plus one summary row per student. */
  protected async exportExcel(): Promise<void> {
    const roster = new Map((this.roster() ?? []).map((p) => [p.email, p]));
    const teams = new Map((this.teams() ?? []).map((t) => [t.id, t.name]));
    const detail: Record<string, string | Date>[] = [];
    const perStudent = new Map<string, Record<AttendanceStatus, number>>();
    for (const sheet of this.sheets() ?? []) {
      for (const [email, rec] of Object.entries(sheet.records)) {
        const p = roster.get(email);
        detail.push({
          Activité: sheet.title,
          Type: sheet.activityType === 'workshop' ? 'Atelier' : 'Rendez-vous',
          Date: sheet.start,
          Nom: p?.lastName ?? '',
          Prénom: p?.firstName ?? '',
          'Adresse institutionnelle': email,
          Formation: p?.program ?? '',
          Équipe: rec.teamId ? (teams.get(rec.teamId) ?? '') : '',
          Statut: ATTENDANCE_LABELS[rec.status],
        });
        const counts = perStudent.get(email) ?? { present: 0, late: 0, absent: 0, excused: 0 };
        counts[rec.status] += 1;
        perStudent.set(email, counts);
      }
    }
    const summary = [...perStudent.entries()].map(([email, c]) => {
      const p = roster.get(email);
      const counted = c.present + c.late + c.absent;
      return {
        Nom: p?.lastName ?? '',
        Prénom: p?.firstName ?? '',
        'Adresse institutionnelle': email,
        Formation: p?.program ?? '',
        Présent: c.present,
        'En retard': c.late,
        Absent: c.absent,
        Excusé: c.excused,
        'Taux d’assiduité': counted ? Math.round(((c.present + c.late) / counted) * 1000) / 10 : '',
      };
    });
    await this.ui.busy(() =>
      this.exporter.excel(`presences-${stamp()}`, [
        { name: 'Synthèse par étudiant', rows: summary },
        { name: 'Détail', rows: detail },
      ]),
    );
  }
}
