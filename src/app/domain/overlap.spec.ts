import type { Booking, BookingConfig, Slot, Workshop } from './models';
import { bookingWorkshopConflicts, checkBooking, generateSlotTimes, overlaps } from './overlap';
import { member, team } from './testing/fixtures';

const at = (h: number, m = 0) => new Date(2027, 3, 12, h, m);
const now = new Date(2027, 3, 10, 9, 0);
const config: BookingConfig = {
  enabled: true,
  slotMinutes: 60,
  maxActivePerTeam: 2,
  minLeadMinutes: 60,
  bufferMinutes: 0,
};
const t1 = team('t1', { 'a@x.tn': member('ING4'), 'b@x.tn': member('LM3') });

const slot = (id: string, h: number, booked = false): Slot => ({
  id,
  expertEmail: 'expert@tsp.fr',
  expertName: 'Expert',
  start: at(h),
  end: at(h + 1),
  location: 'B12',
  booked,
});

const workshop = (id: string, h1: number, h2: number, audience: Workshop['audience']): Workshop => ({
  id,
  title: id,
  description: '',
  kind: 'workshop',
  start: at(h1),
  end: at(h2),
  room: 'A1',
  audience,
  trackAttendance: true,
});

const booking = (id: string, teamId: string, h: number): Booking => ({
  id,
  slotId: id,
  teamId,
  teamName: teamId,
  bookedByEmail: 'a@x.tn',
  expertEmail: 'expert@tsp.fr',
  start: at(h),
  end: at(h + 1),
  location: 'B12',
  topic: '',
});

describe('overlaps', () => {
  it('treats intervals as half-open', () => {
    expect(overlaps({ start: at(9), end: at(10) }, { start: at(10), end: at(11) })).toBe(false);
    expect(overlaps({ start: at(9), end: at(10, 30) }, { start: at(10), end: at(11) })).toBe(true);
  });

  it('applies the buffer', () => {
    expect(overlaps({ start: at(9), end: at(10) }, { start: at(10, 10), end: at(11) }, 15)).toBe(true);
  });
});

describe('checkBooking', () => {
  const all = { type: 'all' as const, programs: [], teamIds: [] };

  it('accepts a free slot with no conflict', () => {
    expect(checkBooking({ slot: slot('s', 14), team: t1, workshops: [], teamBookings: [], config, now })).toBeNull();
  });

  it('refuses a slot during a workshop of the team (by audience)', () => {
    const r = checkBooking({
      slot: slot('s', 10),
      team: t1,
      workshops: [workshop('w', 9, 12, all)],
      teamBookings: [],
      config,
      now,
    });
    expect(r?.code).toBe('conflict');
  });

  it('ignores workshops for another program or team', () => {
    const other = workshop('w', 9, 12, { type: 'programs', programs: ['ISIPA'], teamIds: [] });
    const otherTeam = workshop('w2', 9, 12, { type: 'teams', programs: [], teamIds: ['t9'] });
    expect(
      checkBooking({ slot: slot('s', 10), team: t1, workshops: [other, otherTeam], teamBookings: [], config, now }),
    ).toBeNull();
  });

  it('refuses overlapping own bookings, the limit, closed booking, late or past slots', () => {
    expect(
      checkBooking({
        slot: slot('s', 10),
        team: t1,
        workshops: [],
        teamBookings: [booking('b', 't1', 10)],
        config,
        now,
      })?.code,
    ).toBe('conflict');
    expect(
      checkBooking({
        slot: slot('s', 16),
        team: t1,
        workshops: [],
        teamBookings: [booking('b1', 't1', 10), booking('b2', 't1', 12)],
        config,
        now,
      })?.code,
    ).toBe('limit_reached');
    expect(
      checkBooking({
        slot: slot('s', 16),
        team: t1,
        workshops: [],
        teamBookings: [],
        config: { ...config, enabled: false },
        now,
      })?.code,
    ).toBe('booking_closed');
    expect(
      checkBooking({ slot: slot('s', 16, true), team: t1, workshops: [], teamBookings: [], config, now })?.code,
    ).toBe('already_booked');
    expect(
      checkBooking({ slot: slot('s', 9), team: t1, workshops: [], teamBookings: [], config, now: at(8, 30) })?.code,
    ).toBe('too_late');
    expect(
      checkBooking({ slot: slot('s', 9), team: t1, workshops: [], teamBookings: [], config, now: at(10) })?.code,
    ).toBe('in_past');
  });
});

describe('bookingWorkshopConflicts', () => {
  it('finds bookings that overlap a workshop of the same team', () => {
    const conflicts = bookingWorkshopConflicts(
      [booking('b1', 't1', 10), booking('b2', 't1', 15)],
      [workshop('w', 9, 12, { type: 'teams', programs: [], teamIds: ['t1'] })],
      new Map([['t1', t1]]),
    );
    expect(conflicts.map((c) => c.booking.id)).toEqual(['b1']);
  });
});

describe('generateSlotTimes', () => {
  it('cuts a range into slots and skips existing ones', () => {
    const slots = generateSlotTimes(at(9), at(13), 60, [{ start: at(10), end: at(11) }]);
    expect(slots.map((s) => s.start.getHours())).toEqual([9, 11, 12]);
  });
});
