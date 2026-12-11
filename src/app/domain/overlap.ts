import { audienceIncludesTeam } from './audience';
import type { Booking, BookingConfig, Slot, Team, Workshop } from './models';

export interface Interval {
  start: Date;
  end: Date;
}

export type TeamActivityKind = 'workshop' | 'booking';

export interface TeamActivity extends Interval {
  id: string;
  kind: TeamActivityKind;
  title: string;
}

const MINUTE = 60_000;

/** Half-open intervals [start, end) overlap, optionally requiring a gap of `bufferMinutes`. */
export function overlaps(a: Interval, b: Interval, bufferMinutes = 0): boolean {
  const buffer = bufferMinutes * MINUTE;
  return a.start.getTime() < b.end.getTime() + buffer && b.start.getTime() < a.end.getTime() + buffer;
}

export function isValidInterval(i: Interval): boolean {
  return !Number.isNaN(i.start.getTime()) && !Number.isNaN(i.end.getTime()) && i.end.getTime() > i.start.getTime();
}

/** Everything already in the team's schedule: workshops for its audience and its own bookings. */
export function teamActivities(
  team: Pick<Team, 'id' | 'members'>,
  workshops: readonly Workshop[],
  teamBookings: readonly Booking[],
): TeamActivity[] {
  return [
    ...workshops
      .filter((w) => audienceIncludesTeam(w.audience, team))
      .map((w) => ({ id: w.id, kind: 'workshop' as const, title: w.title, start: w.start, end: w.end })),
    ...teamBookings
      .filter((b) => b.teamId === team.id)
      .map((b) => ({ id: b.id, kind: 'booking' as const, title: 'Rendez-vous expert', start: b.start, end: b.end })),
  ];
}

export function findConflicts(
  candidate: Interval,
  activities: readonly TeamActivity[],
  bufferMinutes = 0,
): TeamActivity[] {
  return activities.filter((a) => overlaps(candidate, a, bufferMinutes));
}

export type BookingRefusal =
  | { code: 'already_booked' }
  | { code: 'in_past' }
  | { code: 'too_late'; minLeadMinutes: number }
  | { code: 'booking_closed' }
  | { code: 'limit_reached'; max: number }
  | { code: 'conflict'; with: TeamActivity[] };

/**
 * Checks done in the app before the booking transaction. The transaction and the
 * security rules still guarantee one booking per slot; these checks give the user
 * a clear reason and enforce what rules cannot express (overlaps, limits).
 */
export function checkBooking(params: {
  slot: Slot;
  team: Pick<Team, 'id' | 'members'>;
  workshops: readonly Workshop[];
  teamBookings: readonly Booking[];
  config: BookingConfig;
  now: Date;
}): BookingRefusal | null {
  const { slot, team, workshops, teamBookings, config, now } = params;
  if (!config.enabled) return { code: 'booking_closed' };
  if (slot.booked) return { code: 'already_booked' };
  if (slot.start.getTime() <= now.getTime()) return { code: 'in_past' };
  if (slot.start.getTime() - now.getTime() < config.minLeadMinutes * MINUTE) {
    return { code: 'too_late', minLeadMinutes: config.minLeadMinutes };
  }
  const upcoming = teamBookings.filter((b) => b.teamId === team.id && b.end.getTime() > now.getTime());
  if (config.maxActivePerTeam !== null && upcoming.length >= config.maxActivePerTeam) {
    return { code: 'limit_reached', max: config.maxActivePerTeam };
  }
  const conflicts = findConflicts(slot, teamActivities(team, workshops, teamBookings), config.bufferMinutes);
  return conflicts.length > 0 ? { code: 'conflict', with: conflicts } : null;
}

export interface ScheduleConflict {
  booking: Booking;
  workshop: Workshop;
}

/** Bookings that overlap a workshop of the same team: shown on the coordinator dashboard. */
export function bookingWorkshopConflicts(
  bookings: readonly Booking[],
  workshops: readonly Workshop[],
  teamsById: ReadonlyMap<string, Pick<Team, 'id' | 'members'>>,
): ScheduleConflict[] {
  const out: ScheduleConflict[] = [];
  for (const booking of bookings) {
    const team = teamsById.get(booking.teamId);
    if (!team) continue;
    for (const workshop of workshops) {
      if (audienceIncludesTeam(workshop.audience, team) && overlaps(booking, workshop)) {
        out.push({ booking, workshop });
      }
    }
  }
  return out;
}

/**
 * Splits [from, to) into consecutive slots of `minutes`, skipping those that
 * overlap `existing` (e.g. the expert's own slots).
 */
export function generateSlotTimes(from: Date, to: Date, minutes: number, existing: readonly Interval[]): Interval[] {
  const out: Interval[] = [];
  if (minutes <= 0) return out;
  for (let t = from.getTime(); t + minutes * MINUTE <= to.getTime(); t += minutes * MINUTE) {
    const candidate = { start: new Date(t), end: new Date(t + minutes * MINUTE) };
    if (!existing.some((e) => overlaps(candidate, e))) out.push(candidate);
  }
  return out;
}
