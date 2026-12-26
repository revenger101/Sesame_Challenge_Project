import { computed, inject, Injectable, type Signal } from '@angular/core';
import type { Observable } from 'rxjs';

import { workshopVisibleTo } from '../../domain/audience';
import type { Booking, Evaluation, Team, WorkshopKind } from '../../domain/models';
import { STAGE_LABELS, WORKSHOP_KIND_LABELS } from '../i18n/fr';
import { SessionService } from '../session/session.service';

import { EditionData, liveWhen } from './edition-data.service';

export type AgendaKind = 'workshop' | 'booking' | 'evaluation';

/** Colour family of an activity (tokens --t-*): what the dot next to its name shows. */
export type ActivityType = 'event' | 'workshop' | 'booking' | 'jury' | 'other';

export const WORKSHOP_TYPES: Record<WorkshopKind, ActivityType> = {
  workshop: 'workshop',
  pitch: 'workshop',
  jury: 'jury',
  event: 'event',
  other: 'other',
};

export interface AgendaItem {
  /** Unique across kinds: `${kind}:${id}`. */
  key: string;
  id: string;
  kind: AgendaKind;
  type: ActivityType;
  title: string;
  subtitle: string;
  start: Date;
  end: Date;
  location: string;
  link: string;
  description?: string;
}

/** Evaluations have no end time: shown as a 30-minute block. */
const EVALUATION_MINUTES = 30;

/**
 * The personal agenda of the signed-in person: workshops that concern them,
 * expert meetings (as a team member or as the expert) and scheduled
 * evaluations. Feeds the home page, the calendar and the local reminders.
 */
@Injectable({ providedIn: 'root' })
export class AgendaService {
  private readonly session = inject(SessionService);
  private readonly data = inject(EditionData);

  private onlyFor<T>(roleActive: Signal<boolean>, source: Observable<T[] | undefined>): Signal<T[] | undefined> {
    return liveWhen<T[]>(roleActive, source, []);
  }

  private readonly ready = computed(() => this.session.status() === 'ready');
  private readonly isStudent = computed(() => this.ready() && this.session.hasRole('student'));
  private readonly isExpert = computed(() => this.ready() && this.session.hasRole('expert'));
  private readonly isEvaluator = computed(() => this.ready() && this.session.hasRole('evaluator'));
  private readonly isSupervisor = computed(() => this.ready() && this.session.hasRole('supervisor'));

  private readonly workshops = liveWhen(this.ready, this.data.workshops$, []);
  private readonly teamBookings = this.onlyFor<Booking>(this.isStudent, this.data.myTeamBookings$);
  private readonly expertBookings = this.onlyFor<Booking>(this.isExpert, this.data.expertBookings$);
  private readonly evaluations = this.onlyFor<Evaluation>(this.isEvaluator, this.data.myEvaluations$);
  private readonly supervised = this.onlyFor<Team>(this.isSupervisor, this.data.supervisedTeams$);

  readonly loading = computed(() => this.workshops() === undefined);
  /** Every source has answered: nothing is missing from `items`. */
  readonly complete = computed(() =>
    [this.workshops, this.teamBookings, this.expertBookings, this.evaluations, this.supervised].every(
      (source) => source() !== undefined,
    ),
  );

  readonly items = computed<AgendaItem[]>(() => {
    const me = this.session.me();
    const email = this.session.email();
    if (!email) return [];
    const viewer = {
      email,
      roles: this.session.roles(),
      program: me?.program ?? null,
      teamId: me?.teamId ?? null,
      supervisedTeamIds: (this.supervised() ?? []).map((t) => t.id),
    };
    const out: AgendaItem[] = [];

    for (const w of this.workshops() ?? []) {
      if (!workshopVisibleTo(w, viewer)) continue;
      out.push({
        key: `workshop:${w.id}`,
        id: w.id,
        kind: 'workshop',
        type: WORKSHOP_TYPES[w.kind],
        title: w.title,
        subtitle: WORKSHOP_KIND_LABELS[w.kind],
        start: w.start,
        end: w.end,
        location: w.room,
        link: '/app/calendar',
        description: w.description,
      });
    }

    const bookings = new Map<string, Booking>();
    for (const b of [...(this.teamBookings() ?? []), ...(this.expertBookings() ?? [])]) bookings.set(b.id, b);
    for (const b of bookings.values()) {
      const asExpert = b.expertEmail === email;
      out.push({
        key: `booking:${b.id}`,
        id: b.id,
        kind: 'booking',
        type: 'booking',
        title: asExpert ? `Rendez-vous : ${b.teamName}` : 'Rendez-vous expert TSP',
        subtitle: b.topic || (asExpert ? 'Accompagnement' : 'Accompagnement de l’équipe'),
        start: b.start,
        end: b.end,
        location: b.location,
        link: '/app/slots',
      });
    }

    for (const ev of this.evaluations() ?? []) {
      if (!ev.scheduledAt || ev.locked) continue;
      out.push({
        key: `evaluation:${ev.id}`,
        id: ev.id,
        kind: 'evaluation',
        type: 'jury',
        title: `Évaluation : ${ev.teamName}`,
        subtitle: STAGE_LABELS[ev.stage],
        start: ev.scheduledAt,
        end: new Date(ev.scheduledAt.getTime() + EVALUATION_MINUTES * 60_000),
        location: ev.room,
        link: `/app/evaluations/${ev.id}`,
      });
    }

    return out.sort((a, b) => a.start.getTime() - b.start.getTime());
  });

  /** Items not finished yet, soonest first. */
  upcoming(now = new Date()): AgendaItem[] {
    return this.items().filter((i) => i.end.getTime() >= now.getTime());
  }
}
