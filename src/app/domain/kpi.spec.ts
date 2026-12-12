import { computeDashboard, type DashboardInput } from './kpi';
import type { AttendanceSheet, Booking, Slot, StudentResult, Workshop } from './models';
import { edition, evaluation, member, person, team } from './testing/fixtures';

const at = (d: number, h: number) => new Date(2027, 3, d, h);
const now = at(12, 12);

function input(): DashboardInput {
  const t1 = team(
    't1',
    {
      'a@x.tn': member('ING4'),
      'b@x.tn': member('ING4'),
      'c@x.tn': member('ING4'),
      'd@x.tn': member('ING4'),
      'e@x.tn': member('LM3'),
    },
    {
      supervisorEmail: 'sup@x.tn',
      sheet: { title: 'T', need: 'N', solution: 'S', moodleUrl: 'https://moodle' },
      depositStatus: 'deposited',
    },
  );
  const t2 = team('t2', { 'f@x.tn': member('ING4'), 'g@x.tn': member('LM3') });
  const roster = [
    ...['a', 'b', 'c', 'd'].map((x) => person(`${x}@x.tn`, { teamId: 't1', uid: `u${x}` })),
    person('e@x.tn', { program: 'LM3', teamId: 't1' }),
    person('f@x.tn', { teamId: 't2' }),
    person('g@x.tn', { program: 'LM3', teamId: 't2' }),
    person('h@x.tn', { program: 'LM3' }),
    person('sup@x.tn', { program: null, roles: ['supervisor', 'evaluator'] }),
  ];
  const workshop: Workshop = {
    id: 'w1',
    title: 'Atelier 1',
    description: '',
    kind: 'workshop',
    start: at(12, 9),
    end: at(12, 11),
    room: 'A',
    audience: { type: 'all', programs: [], teamIds: [] },
    trackAttendance: true,
  };
  const upcoming: Workshop = { ...workshop, id: 'w2', title: 'Atelier 2', start: at(13, 9), end: at(13, 10) };
  const slots: Slot[] = [
    {
      id: 's1',
      expertEmail: 'x@tsp.fr',
      expertName: 'Expert',
      start: at(12, 10),
      end: at(12, 11),
      location: '',
      booked: true,
    },
    {
      id: 's2',
      expertEmail: 'x@tsp.fr',
      expertName: 'Expert',
      start: at(14, 10),
      end: at(14, 11),
      location: '',
      booked: false,
    },
  ];
  const bookings: Booking[] = [
    {
      id: 's1',
      slotId: 's1',
      teamId: 't1',
      teamName: 't1',
      bookedByEmail: 'a@x.tn',
      expertEmail: 'x@tsp.fr',
      start: at(12, 10),
      end: at(12, 11),
      location: '',
      topic: '',
    },
  ];
  const attendance: AttendanceSheet[] = [
    {
      id: 'workshop_w1',
      activityType: 'workshop',
      activityId: 'w1',
      title: 'Atelier 1',
      start: at(12, 9),
      updatedByEmail: 'c@x.tn',
      records: {
        'a@x.tn': { status: 'present', teamId: 't1' },
        'b@x.tn': { status: 'late', teamId: 't1' },
        'c@x.tn': { status: 'absent', teamId: 't1' },
        'd@x.tn': { status: 'excused', teamId: 't1' },
      },
    },
  ];
  const results: StudentResult[] = [12, 15, 8].map((final, i) => ({
    email: `${'abc'[i]}@x.tn`,
    firstName: '',
    lastName: '',
    program: 'ING4',
    teamId: 't1',
    teamName: 't1',
    weekGrades: [],
    weekAvg: null,
    juryGrade: null,
    finalBeforeBonus: final,
    bonus: 0,
    final,
    status: 'complete' as const,
    issues: [],
    computedAt: at(12, 8),
  }));
  return {
    edition: edition({ phase: 'challenge' }),
    roster,
    teams: [t1, t2],
    invitations: [],
    workshops: [workshop, upcoming],
    slots,
    bookings,
    attendance,
    evaluations: [
      evaluation({ id: 'e1', stage: 'week', teamId: 't1', status: 'done', locked: true }),
      evaluation({
        id: 'e2',
        stage: 'jury',
        teamId: 't1',
        status: 'in_progress',
        locked: false,
        scheduledAt: at(12, 8),
        updatedAt: at(12, 9),
      }),
    ],
    results,
    now,
  };
}

describe('computeDashboard', () => {
  const k = computeDashboard(input());

  it('counts people, teams and compliance', () => {
    expect(k.people).toMatchObject({
      students: 8,
      activated: 4,
      withTeam: 7,
      withoutTeam: 1,
      withoutTeamByProgram: { LM3: 1 },
    });
    expect(k.people.activationRate).toBe(0.5);
    expect(k.teams).toMatchObject({
      total: 2,
      compliant: 1,
      incomplete: 1,
      nonCompliant: 1,
      withSupervisor: 1,
      sheetComplete: 1,
    });
    expect(k.teams.compositionDistribution).toEqual({ '4 ING4 + 1 LM3': 1, '1 ING4 + 1 LM3': 1 });
    expect(k.teams.depositByStatus).toMatchObject({ deposited: 1, todo: 1 });
    expect(k.supervisorLoad).toEqual([{ email: 'sup@x.tn', name: 'Prénom sup', teams: 1 }]);
  });

  it('computes slots, conflicts and workshops', () => {
    expect(k.slots).toMatchObject({
      total: 2,
      booked: 1,
      free: 1,
      upcomingFree: 1,
      bookingRate: 0.5,
      teamsWithBooking: 1,
      teamsWithoutBooking: 1,
    });
    expect(k.slots.byDay).toEqual([
      { day: at(12, 0), total: 1, booked: 1 },
      { day: at(14, 0), total: 1, booked: 0 },
    ]);
    expect(k.slots.conflicts.map((c) => c.workshop.id)).toEqual(['w1']);
    expect(k.workshops).toMatchObject({ total: 2, upcoming: 1, past: 1, hoursPlanned: 3 });
    expect(k.workshops.next?.id).toBe('w2');
  });

  it('computes attendance without counting excused absences', () => {
    expect(k.attendance).toMatchObject({ present: 1, late: 1, absent: 1, excused: 1 });
    expect(k.attendance.rate).toBe(0.6667);
    expect(k.attendance.lowAttendance.map((p) => p.email)).toEqual(['c@x.tn']);
    expect(k.attendance.byActivity[0]).toMatchObject({ expected: 8, recorded: 4, rate: 0.6667 });
  });

  it('computes evaluation progress and grade statistics', () => {
    expect(k.evaluations.byStatus).toMatchObject({ done: 1, in_progress: 1 });
    expect(k.evaluations.completionRate).toBe(0.5);
    expect(k.evaluations.overdue).toBe(1);
    expect(k.evaluations.teamsWithoutJury).toBe(1);
    expect(k.grades).toMatchObject({
      published: 3,
      mean: 11.67,
      median: 12,
      min: 8,
      max: 15,
      passRate: 0.6667,
      outdated: true,
    });
    // Buckets of 4 points: [0,4) [4,8) [8,12) [12,16) [16,20]
    expect(k.grades.distribution.map((b) => b.count)).toEqual([0, 0, 1, 2, 0]);
  });

  it('leaves absent evaluators out of both sides of the completion rate', () => {
    const base = input();
    const absent = evaluation({ id: 'abs', stage: 'jury', teamId: 't1', status: 'evaluator_absent', locked: true });
    const e = computeDashboard({ ...base, evaluations: [...base.evaluations, absent] }).evaluations;
    expect(e.total).toBe(k.evaluations.total + 1);
    expect(e).toMatchObject({ validated: 1, countable: 2, completionRate: 0.5 });
  });

  it('raises alerts sorted by severity', () => {
    const codes = k.alerts.map((a) => a.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'students_without_team',
        'non_compliant_teams',
        'booking_conflicts',
        'overdue_evaluations',
        'results_outdated',
      ]),
    );
    const severities = k.alerts.map((a) => a.severity);
    expect(severities).toEqual(
      [...severities].sort(
        (a, b) => ['danger', 'warning', 'info'].indexOf(a) - ['danger', 'warning', 'info'].indexOf(b),
      ),
    );
  });
});
