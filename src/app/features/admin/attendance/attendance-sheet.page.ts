import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';

import { EditionData, live } from '../../../core/data/edition-data.service';
import { ScheduleRepository } from '../../../core/data/schedule.repository';
import { ATTENDANCE_LABELS } from '../../../core/i18n/fr';
import { SessionService } from '../../../core/session/session.service';
import { UiService } from '../../../core/ui/ui.service';
import { type HasUnsavedChanges, warnOnUnload } from '../../../core/ui/unsaved-changes';
import { expectedStudents } from '../../../domain/audience';
import { attendanceId } from '../../../domain/ids';
import type { ActivityType, AttendanceRecord, AttendanceStatus } from '../../../domain/models';
import { counted } from '../../../domain/plural';
import { normalizeKey } from '../../../domain/roster-import';
import { IONIC } from '../../../shared/ionic';
import { SHARED_PIPES } from '../../../shared/pipes';
import { StatusBannerComponent } from '../../../shared/status-banner.component';
import { UI } from '../../../shared/ui';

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
        <ion-buttons slot="start"
          ><ion-back-button defaultHref="/app/admin/attendance" text="" aria-label="Retour"
        /></ion-buttons>
        <ion-title>{{ activity()?.title || 'Feuille de présence' }}</ion-title>
      </ion-toolbar>
      <app-status-banner />
    </ion-header>

    <ion-content>
      <div class="page page--narrow">
        @if (activity(); as a) {
          <p class="ds-lead">{{ a.start | frDate: 'range' : a.end }}{{ a.place ? ' · ' + a.place : '' }}</p>
          @if (sheet(); as s) {
            <p class="ds-small ds-muted">Dernière saisie par {{ s.updatedByEmail }} le {{ s.updatedAt | frDate }}</p>
          }

          @if (a.attendees.length === 0) {
            <div class="ds-card ds-empty">
              <div class="ds-empty__ill"><ion-icon name="people-outline" aria-hidden="true" /></div>
              <h3>Aucun étudiant attendu</h3>
              <p>Le public de l’activité ne compte aucun étudiant.</p>
            </div>
          } @else {
            <div class="ds-sheet-tools">
              <ion-searchbar
                class="ds-search"
                placeholder="Nom"
                aria-label="Chercher un étudiant"
                [debounce]="150"
                [value]="query()"
                (ionInput)="query.set($event.detail.value ?? '')"
              />
              @if (!session.readOnly()) {
                <ion-button fill="outline" (click)="markAll('present')">Tous présents</ion-button>
              }
            </div>
            <div class="ds-att__legend" aria-hidden="true">
              @for (st of statuses; track st) {
                <span>{{ shortLabels[st] }}</span>
              }
            </div>
            <ul class="ds-list">
              @for (p of shown(); track p.email) {
                @let current = records()[p.email]?.status;
                <li class="ds-row ds-att">
                  <span class="ds-row__main">
                    <span class="ds-row__title">{{ p.lastName }} {{ p.firstName }}</span>
                    <span class="ds-row__sub"
                      >{{ teamName(p.teamId) }}
                      @if (p.extra) {
                        · <span class="ds-warn-text">plus attendu</span>
                      }
                    </span>
                  </span>
                  <span class="ds-att__choices" role="radiogroup" [attr.aria-label]="'Présence de ' + (p | fullName)">
                    @for (st of statuses; track st) {
                      <button
                        type="button"
                        role="radio"
                        class="ds-att__btn"
                        [attr.data-status]="st"
                        [attr.aria-checked]="current === st"
                        [attr.aria-label]="labels[st]"
                        [title]="labels[st]"
                        [disabled]="session.readOnly()"
                        (click)="set(p, st)"
                      >
                        {{ letters[st] }}
                      </button>
                    }
                  </span>
                </li>
              } @empty {
                <li class="ds-row"><span class="ds-row__sub">Aucun étudiant trouvé.</span></li>
              }
            </ul>
            <p class="ds-small ds-muted">
              {{ summary().present | counted: 'présent' }} · {{ summary().late }} en retard ·
              {{ summary().absent | counted: 'absent' }} · {{ summary().excused | counted: 'excusé' }}
            </p>
          }
        } @else if (loading()) {
          <ion-skeleton-text animated style="height: 240px; border-radius: 18px" />
        } @else {
          <div class="ds-card ds-empty">
            <div class="ds-empty__ill"><ion-icon name="alert-circle-outline" aria-hidden="true" /></div>
            <h3>Activité introuvable</h3>
            <p>Elle a peut-être été supprimée.</p>
          </div>
        }
      </div>
    </ion-content>

    @if (activity(); as a) {
      @if (!session.readOnly() && a.attendees.length > 0) {
        <ion-footer class="ds-footbar">
          <div class="ds-savebar">
            <span class="ds-savebar__text"
              >{{ a.attendees.length - summary().unset }} sur {{ a.attendees.length }} renseigné{{
                a.attendees.length - summary().unset > 1 ? 's' : ''
              }}</span
            >
            <ion-button (click)="save()" [disabled]="!dirty()">Enregistrer</ion-button>
          </div>
        </ion-footer>
      }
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
  protected readonly letters: Record<AttendanceStatus, string> = { present: 'P', late: 'R', absent: 'A', excused: 'E' };
  protected readonly shortLabels: Record<AttendanceStatus, string> = {
    present: 'Prés.',
    late: 'Retard',
    absent: 'Abs.',
    excused: 'Excusé',
  };
  protected readonly query = signal('');
  protected readonly shown = computed(() => {
    const q = normalizeKey(this.query());
    const list = this.activity()?.attendees ?? [];
    return q
      ? list.filter((p) => normalizeKey(`${p.firstName}${p.lastName}${p.lastName}${p.firstName}`).includes(q))
      : list;
  });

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
