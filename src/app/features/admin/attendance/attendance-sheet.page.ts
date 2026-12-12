import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { ScheduleRepository } from '../../../core/data/schedule.repository';
import { ATTENDANCE_COLORS, ATTENDANCE_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { type HasUnsavedChanges, warnOnUnload } from '../../../core/ui/unsaved-changes';
import { expectedStudents } from '../../../domain/audience';
import { attendanceId } from '../../../domain/ids';
import type { ActivityType, AttendanceRecord, AttendanceStatus } from '../../../domain/models';
import { counted, pluralOf } from '../../../domain/plural';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI, type Stat } from '../../../shared/ui';

interface Attendee {
  email: string;
  firstName: string;
  lastName: string;
  program: string | null;
  teamId: string | null;
  /** Recorded on the sheet but no longer expected (audience or team changed). */
  extra: boolean;
}

interface Activity {
  title: string;
  start: Date;
  end: Date;
  place: string;
  attendees: Attendee[];
}

const STATUSES: readonly AttendanceStatus[] = ['present', 'late', 'absent', 'excused'];

@Component({
  selector: 'app-attendance-sheet',
  host: { '(window:beforeunload)': 'onUnload($event)' },
  imports: [...IONIC, ...SHARED_PIPES, ...UI, StatusBannerComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/app/admin/attendance" /></ion-buttons>
        <ion-title>Feuille de présence</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow stack">
        @if (activity(); as a) {
          <div class="panel">
            <h2 class="ion-no-margin">{{ a.title }}</h2>
            <p class="muted ion-no-margin">
              {{ a.start | frDate: 'range' : a.end }}{{ a.place ? ' · ' + a.place : '' }}
            </p>
            @if (sheet(); as s) {
              <p class="hint">Dernière saisie par {{ s.updatedByEmail }} le {{ s.updatedAt | frDate }}</p>
            }
          </div>

          <app-stats [items]="counts()" />

          <div class="day-head ion-no-margin">
            <div class="section-title">{{ a.attendees.length | counted: 'étudiant' }}</div>
            <ion-button fill="outline" size="small" (click)="markAll('present')" [disabled]="session.readOnly()"
              ><ion-icon slot="start" name="checkmark-outline" />Tous présents</ion-button
            >
          </div>

          @if (a.attendees.length === 0) {
            <div class="empty"><ion-icon name="people-outline" />Aucun étudiant attendu pour cette activité.</div>
          } @else {
            <ion-list lines="full" class="panel ion-no-padding">
              @for (p of a.attendees; track p.email) {
                <ion-item>
                  <app-avatar slot="start" [name]="p | fullName" />
                  <div class="item-flex">
                    <ion-label class="ion-text-wrap">
                      <h3>{{ p.lastName }} {{ p.firstName }}</h3>
                      <p>{{ p.program || '—' }} · {{ teamName(p.teamId) }}</p>
                      @if (p.extra) {
                        <p>Plus attendu à cette activité</p>
                      }
                    </ion-label>
                    <div class="item-flex__side">
                      <div class="choice" role="group" [attr.aria-label]="'Présence de ' + (p | fullName)">
                        @for (s of statuses; track s) {
                          @let on = records()[p.email]?.status === s;
                          <ion-button
                            class="choice__btn"
                            [class.choice__btn--on]="on"
                            [fill]="on ? 'solid' : 'clear'"
                            [color]="on ? colors[s] : undefined"
                            [attr.aria-pressed]="on"
                            [disabled]="session.readOnly()"
                            (click)="set(p, s)"
                            >{{ labels[s] }}</ion-button
                          >
                        }
                      </div>
                    </div>
                  </div>
                </ion-item>
              }
            </ion-list>
          }
        } @else if (loading()) {
          <ion-progress-bar type="indeterminate" />
        } @else {
          <div class="empty"><ion-icon name="alert-circle-outline" />Activité introuvable (supprimée ?).</div>
        }
      </div>
    </ion-content>

    @if (activity() && !session.readOnly()) {
      <ion-footer>
        <ion-toolbar>
          <div class="action-bar">
            <div class="action-bar__info">
              {{ dirty() ? 'Modifications non enregistrées' : 'Aucune modification' }}
            </div>
            <div class="action-bar__buttons">
              <ion-button (click)="save()" [disabled]="!dirty()"
                ><ion-icon slot="start" name="checkmark-outline" />Enregistrer</ion-button
              >
            </div>
          </div>
        </ion-toolbar>
      </ion-footer>
    }
  `,
})
export class AttendanceSheetPage implements HasUnsavedChanges {
  /** Guarded by unsavedChangesGuard (navigation) and onUnload (reload / closing the tab). */
  hasUnsavedChanges(): boolean {
    return this.dirty();
  }

  protected onUnload(event: BeforeUnloadEvent): void {
    warnOnUnload(this, event);
  }

  readonly activityType = input.required<ActivityType>();
  readonly activityId = input.required<string>();

  protected readonly session = inject(SessionService);
  private readonly data = inject(EditionData);
  private readonly repo = inject(ScheduleRepository);
  private readonly ui = inject(UiService);

  protected readonly statuses = STATUSES;
  protected readonly labels = ATTENDANCE_LABELS;
  protected readonly colors = ATTENDANCE_COLORS;

  private readonly workshops = live(this.data.workshops$);
  private readonly bookings = live(this.data.bookings$);
  private readonly sheets = live(this.data.attendance$);
  private readonly roster = live(this.data.roster$);
  private readonly teams = live(this.data.teams$);

  private readonly teamNames = computed(() => new Map((this.teams() ?? []).map((t) => [t.id, t.name])));
  private readonly sheetId = computed(() => attendanceId(this.activityType(), this.activityId()));
  protected readonly sheet = computed(() => (this.sheets() ?? []).find((s) => s.id === this.sheetId()) ?? null);

  protected readonly loading = computed(
    () =>
      this.workshops() === undefined ||
      this.bookings() === undefined ||
      this.roster() === undefined ||
      this.sheets() === undefined,
  );

  /** Local edits; reset from the stored sheet when it is first loaded or changes elsewhere. */
  protected readonly records = signal<Record<string, AttendanceRecord>>({});
  protected readonly dirty = signal(false);

  constructor() {
    effect(() => {
      const stored = this.sheet();
      if (this.loading()) return;
      untracked(() => {
        if (!this.dirty()) this.records.set({ ...(stored?.records ?? {}) });
      });
    });
  }

  protected readonly activity = computed<Activity | null>(() => {
    if (this.loading()) return null;
    const roster = this.roster() ?? [];
    const stored = this.sheet()?.records ?? {};
    let base: Omit<Activity, 'attendees'>;
    let expected: Attendee[];

    if (this.activityType() === 'workshop') {
      const w = (this.workshops() ?? []).find((x) => x.id === this.activityId());
      if (!w) return null;
      base = { title: w.title, start: w.start, end: w.end, place: w.room };
      expected = expectedStudents(w.audience, roster).map((p) => ({
        email: p.email,
        firstName: p.firstName,
        lastName: p.lastName,
        program: p.program,
        teamId: p.teamId,
        extra: false,
      }));
    } else {
      const b = (this.bookings() ?? []).find((x) => x.slotId === this.activityId());
      if (!b) return null;
      base = { title: `Rendez-vous expert — ${b.teamName}`, start: b.start, end: b.end, place: b.location };
      const team = (this.teams() ?? []).find((t) => t.id === b.teamId);
      expected = Object.entries(team?.members ?? {}).map(([email, m]) => ({
        email,
        ...m,
        teamId: b.teamId,
        extra: false,
      }));
    }

    const known = new Set(expected.map((p) => p.email));
    const people = new Map(roster.map((p) => [p.email, p]));
    const extras: Attendee[] = Object.entries(stored)
      .filter(([email]) => !known.has(email))
      .map(([email, rec]) => {
        const p = people.get(email);
        return {
          email,
          firstName: p?.firstName ?? '',
          lastName: p?.lastName ?? email,
          program: p?.program ?? null,
          teamId: rec.teamId,
          extra: true,
        };
      });
    const attendees = [...expected, ...extras].sort(
      (a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName),
    );
    return { ...base, attendees };
  });

  protected readonly summary = computed(() => {
    const out: Record<AttendanceStatus | 'unset', number> = { present: 0, late: 0, absent: 0, excused: 0, unset: 0 };
    const records = this.records();
    for (const p of this.activity()?.attendees ?? []) out[records[p.email]?.status ?? 'unset'] += 1;
    return out;
  });

  protected readonly counts = computed<Stat[]>(() => {
    const s = this.summary();
    return [
      { value: s.present, label: pluralOf(s.present, 'présent'), tone: 'success' },
      { value: s.late, label: 'en retard', tone: s.late ? 'warning' : 'neutral' },
      { value: s.absent, label: pluralOf(s.absent, 'absent'), tone: s.absent ? 'danger' : 'neutral' },
      { value: s.excused, label: pluralOf(s.excused, 'excusé') },
      { value: s.unset, label: 'à saisir' },
    ];
  });

  protected teamName(teamId: string | null): string {
    return teamId ? (this.teamNames().get(teamId) ?? 'équipe supprimée') : 'sans équipe';
  }

  protected set(p: Attendee, status: AttendanceStatus): void {
    this.records.update((r) => ({ ...r, [p.email]: { status, teamId: p.teamId } }));
    this.dirty.set(true);
  }

  protected markAll(status: AttendanceStatus): void {
    const attendees = this.activity()?.attendees ?? [];
    this.records.update((r) => {
      const next = { ...r };
      for (const p of attendees) if (!next[p.email]) next[p.email] = { status, teamId: p.teamId };
      return next;
    });
    this.dirty.set(true);
  }

  protected async save(): Promise<void> {
    const eid = this.session.editionId();
    const a = this.activity();
    if (!eid || !a) return;
    const unset = this.summary().unset;
    if (unset > 0) {
      const ok = await this.ui.confirm({
        header: `${counted(unset, 'étudiant non saisi', 'étudiants non saisis')}`,
        message:
          'Ils ne comptent pas dans le taux d’assiduité tant qu’ils ne sont pas saisis. Enregistrer quand même ?',
        confirmText: 'Enregistrer',
      });
      if (!ok) return;
    }
    const done = await this.ui.busy(
      () =>
        this.repo
          .saveAttendance(eid, {
            id: this.sheetId(),
            activityType: this.activityType(),
            activityId: this.activityId(),
            title: a.title,
            start: a.start,
            records: this.records(),
          })
          .then(() => true),
      { success: 'Feuille de présence enregistrée.' },
    );
    if (done) this.dirty.set(false);
  }
}
