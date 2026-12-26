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
import { MeButtonComponent } from '../../../shared/ds';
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
  imports: [MeButtonComponent, ...IONIC, ...SHARED_PIPES, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>Présences</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="exportExcel()" title="Exporter en Excel" aria-label="Exporter en Excel"
            ><ion-icon slot="icon-only" name="download-outline"
          /></ion-button>
        </ion-buttons>
        <ion-buttons slot="end"><app-me-button /></ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [value]="filter()" (ionChange)="filter.set($any($event.detail.value))">
          <ion-segment-button value="toFill">À remplir ({{ counts().toFill }})</ion-segment-button>
          <ion-segment-button value="filled">Remplies ({{ counts().filled }})</ion-segment-button>
          <ion-segment-button value="upcoming">À venir ({{ counts().upcoming }})</ion-segment-button>
          <ion-segment-button value="all">Toutes</ion-segment-button>
        </ion-segment>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow stack">
        <p class="small muted ion-no-margin">
          Ateliers marqués « feuille de présence » et rendez-vous avec les experts. Le taux d’assiduité par étudiant est
          calculé sur les feuilles remplies (tableau de bord).
        </p>
        @if (loading()) {
          <ion-progress-bar type="indeterminate" />
        } @else if (visible().length === 0) {
          <div class="empty"><ion-icon name="clipboard-outline" />{{ emptyText[filter()] }}</div>
        } @else {
          <ion-list lines="full" class="panel ion-no-padding">
            @for (a of visible(); track a.type + a.id) {
              <ion-item button [routerLink]="['/app/admin/attendance', a.type, a.id]" [detail]="true">
                <ion-icon
                  slot="start"
                  [name]="a.type === 'workshop' ? 'easel-outline' : 'chatbubbles-outline'"
                  aria-hidden="true"
                />
                <div class="item-flex">
                  <ion-label class="ion-text-wrap">
                    <h3>{{ a.title }}</h3>
                    <p>{{ a.start | frDate: 'range' : a.end }}</p>
                    <p>{{ a.subtitle }}</p>
                  </ion-label>
                  <div class="item-flex__side">
                    @if (a.sheet) {
                      <ion-badge color="success">{{ a.presentRate | pct }} présents</ion-badge>
                      <span class="small muted">{{ recordedCount(a.sheet) }} / {{ a.expected }} saisis</span>
                    } @else if (a.start.getTime() > now().getTime()) {
                      <ion-badge color="medium">À venir</ion-badge>
                    } @else {
                      <ion-badge color="warning">À remplir</ion-badge>
                    }
                  </div>
                </div>
              </ion-item>
            }
          </ion-list>
        }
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
