import { expectedStudents } from './audience';
import { checkComposition, type CompositionIssueCode } from './composition';
import { isRegistrationOpen } from './edition-defaults';
import {
  EDITION_ROLES,
  EVALUATION_STATUSES,
  fullName,
  type AttendanceSheet,
  type Booking,
  type Edition,
  type Evaluation,
  type EvaluationStage,
  type EvaluationStatus,
  type Invitation,
  type InvitationStatus,
  type Role,
  type RosterEntry,
  type Slot,
  type StudentResult,
  type Team,
  type Workshop,
} from './models';
import { bookingWorkshopConflicts, type ScheduleConflict } from './overlap';
import { countBy, histogram, mean, median, ratio, roundTo, type Bucket } from './stats';

/**
 * Every indicator of the coordinator dashboard (spec section 9), computed from
 * the live collections of one edition. Pure function: the dashboard page only
 * renders what this returns.
 */

export interface DashboardInput {
  edition: Edition;
  roster: readonly RosterEntry[];
  teams: readonly Team[];
  invitations: readonly Invitation[];
  workshops: readonly Workshop[];
  slots: readonly Slot[];
  bookings: readonly Booking[];
  attendance: readonly AttendanceSheet[];
  evaluations: readonly Evaluation[];
  results: readonly StudentResult[];
  now: Date;
}

export type AlertCode =
  | 'students_without_team'
  | 'non_compliant_teams'
  | 'teams_without_supervisor'
  | 'teams_without_sheet'
  | 'booking_conflicts'
  | 'teams_over_booking_limit'
  | 'low_attendance'
  | 'overdue_evaluations'
  | 'teams_without_jury'
  | 'inactive_accounts'
  | 'results_outdated'
  | 'pending_invitations_after_deadline';

export interface DashboardAlert {
  code: AlertCode;
  severity: 'danger' | 'warning' | 'info';
  count: number;
}

export interface PersonRate {
  email: string;
  name: string;
  teamId: string | null;
  rate: number;
  sessions: number;
}

export interface DashboardKpis {
  phase: Edition['phase'];
  registration: { open: boolean; deadline: Date | null; daysLeft: number | null };
  people: {
    students: number;
    byProgram: Record<string, number>;
    activated: number;
    activationRate: number | null;
    withTeam: number;
    withoutTeam: number;
    withoutTeamByProgram: Record<string, number>;
    staffByRole: Record<Role, number>;
  };
  teams: {
    total: number;
    compliant: number;
    incomplete: number;
    nonCompliant: number;
    complianceRate: number | null;
    avgSize: number | null;
    sizeDistribution: Record<string, number>;
    compositionDistribution: Record<string, number>;
    issueCounts: Partial<Record<CompositionIssueCode, number>>;
    withSupervisor: number;
    sheetComplete: number;
    autoAssigned: number;
    finalists: number;
    prizesAwarded: number;
    depositByStatus: Record<string, number>;
  };
  supervisorLoad: { email: string; name: string; teams: number }[];
  invitations: Record<InvitationStatus, number>;
  workshops: {
    total: number;
    upcoming: number;
    past: number;
    hoursPlanned: number;
    byKind: Record<string, number>;
    next: Workshop | null;
  };
  slots: {
    total: number;
    booked: number;
    free: number;
    upcomingFree: number;
    bookingRate: number | null;
    teamsWithBooking: number;
    teamsWithoutBooking: number;
    bookingsPerTeam: Record<string, number>;
    teamsOverLimit: number;
    byExpert: { email: string; name: string; total: number; booked: number }[];
    /** Published and booked slots per local day, in chronological order. */
    byDay: { day: Date; total: number; booked: number }[];
    conflicts: ScheduleConflict[];
  };
  attendance: {
    sheets: number;
    present: number;
    late: number;
    absent: number;
    excused: number;
    rate: number | null;
    byActivity: { id: string; title: string; start: Date; expected: number; recorded: number; rate: number | null }[];
    byProgram: Record<string, number | null>;
    lowAttendance: PersonRate[];
  };
  evaluations: {
    total: number;
    byStatus: Record<EvaluationStatus, number>;
    byStage: Record<EvaluationStage, { total: number; validated: number }>;
    locked: number;
    /** completionRate = validated / countable (absent evaluators are left out of both). */
    validated: number;
    countable: number;
    completionRate: number | null;
    overdue: number;
    teamsWithoutJury: number;
    evaluatorLoad: { email: string; name: string; total: number; validated: number }[];
  };
  grades: {
    published: number;
    complete: number;
    incomplete: number;
    mean: number | null;
    median: number | null;
    min: number | null;
    max: number | null;
    passRate: number | null;
    distribution: Bucket[];
    byProgram: Record<string, number | null>;
    teamAverages: { teamId: string; teamName: string; mean: number }[];
    lastComputedAt: Date | null;
    outdated: boolean;
  };
  alerts: DashboardAlert[];
}

const DAY = 86_400_000;

export function sheetComplete(t: Pick<Team, 'sheet'>): boolean {
  const s = t.sheet;
  return !!(s?.title?.trim() && s.need?.trim() && s.solution?.trim() && s.moodleUrl?.trim());
}

function compositionLabel(t: Team, programOrder: readonly string[]): string {
  const counts = countBy(Object.values(t.members), (m) => m.program ?? '?');
  const keys = Object.keys(counts).sort((a, b) => {
    const ia = programOrder.indexOf(a);
    const ib = programOrder.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  return keys.map((k) => `${counts[k]} ${k}`).join(' + ') || 'vide';
}

const pct = (v: number | null) => (v === null ? null : roundTo(v, 4));

export function computeDashboard(input: DashboardInput): DashboardKpis {
  const { edition, roster, teams, invitations, workshops, slots, bookings, attendance, evaluations, results, now } =
    input;
  const nowMs = now.getTime();
  const programOrder = edition.programs.map((p) => p.id);
  const active = roster.filter((p) => p.active);
  const students = active.filter((p) => p.roles.includes('student'));
  const rosterByEmail = new Map(roster.map((p) => [p.email, p]));
  const nameOf = (email: string) => {
    const p = rosterByEmail.get(email);
    return p ? fullName(p) : email;
  };
  const teamsById = new Map(teams.map((t) => [t.id, t]));

  // People
  const withTeam = students.filter((s) => s.teamId && teamsById.has(s.teamId));
  const withoutTeam = students.filter((s) => !s.teamId || !teamsById.has(s.teamId));
  const staffByRole = Object.fromEntries(
    EDITION_ROLES.map((r) => [r, active.filter((p) => p.roles.includes(r)).length]),
  ) as Record<Role, number>;

  // Teams
  const reports = teams.map((t) => ({
    team: t,
    report: checkComposition(Object.values(t.members), edition.teamRules),
  }));
  const issueCounts: Partial<Record<CompositionIssueCode, number>> = {};
  for (const { report } of reports) {
    for (const code of new Set(report.issues.map((i) => i.code))) issueCounts[code] = (issueCounts[code] ?? 0) + 1;
  }
  const compliant = reports.filter((r) => r.report.compliant).length;
  const incomplete = reports.filter((r) => r.report.incompleteOnly).length;
  const depositByStatus: Record<string, number> = Object.fromEntries(edition.depositStatuses.map((s) => [s.id, 0]));
  for (const t of teams) {
    const key = t.depositStatus ?? edition.depositStatuses[0]?.id ?? 'none';
    depositByStatus[key] = (depositByStatus[key] ?? 0) + 1;
  }

  const supervisorLoad = active
    .filter((p) => p.roles.includes('supervisor'))
    .map((p) => ({
      email: p.email,
      name: fullName(p),
      teams: teams.filter((t) => t.supervisorEmail === p.email).length,
    }))
    .sort((a, b) => b.teams - a.teams || a.name.localeCompare(b.name));

  // Workshops
  const upcomingWorkshops = workshops
    .filter((w) => w.end.getTime() >= nowMs)
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  // Slots and bookings
  const bookingsPerTeamCount = countBy(bookings, (b) => b.teamId);
  const bookingsPerTeam: Record<string, number> = {};
  for (const t of teams) {
    const n = bookingsPerTeamCount[t.id] ?? 0;
    const key = n >= 3 ? '3+' : String(n);
    bookingsPerTeam[key] = (bookingsPerTeam[key] ?? 0) + 1;
  }
  const maxActive = edition.booking.maxActivePerTeam;
  const teamsOverLimit =
    maxActive === null
      ? 0
      : teams.filter((t) => bookings.filter((b) => b.teamId === t.id && b.end.getTime() > nowMs).length > maxActive)
          .length;
  const experts = new Map<string, { email: string; name: string; total: number; booked: number }>();
  for (const s of slots) {
    const e = experts.get(s.expertEmail) ?? { email: s.expertEmail, name: s.expertName, total: 0, booked: 0 };
    e.total += 1;
    if (s.booked) e.booked += 1;
    experts.set(s.expertEmail, e);
  }
  const slotDays = new Map<number, { day: Date; total: number; booked: number }>();
  for (const s of slots) {
    const day = new Date(s.start.getFullYear(), s.start.getMonth(), s.start.getDate());
    const d = slotDays.get(day.getTime()) ?? { day, total: 0, booked: 0 };
    d.total += 1;
    if (s.booked) d.booked += 1;
    slotDays.set(day.getTime(), d);
  }
  const conflicts = bookingWorkshopConflicts(bookings, workshops, teamsById);
  const teamsWithBooking = new Set(bookings.map((b) => b.teamId).filter((id) => teamsById.has(id))).size;

  // Attendance
  const totals = { present: 0, late: 0, absent: 0, excused: 0 };
  const perPerson = new Map<string, { attended: number; counted: number }>();
  const byActivity: DashboardKpis['attendance']['byActivity'] = [];
  for (const sheet of attendance) {
    let attended = 0;
    let counted = 0;
    for (const [email, rec] of Object.entries(sheet.records)) {
      totals[rec.status] += 1;
      if (rec.status === 'excused') continue;
      const ok = rec.status === 'present' || rec.status === 'late';
      counted += 1;
      if (ok) attended += 1;
      const p = perPerson.get(email) ?? { attended: 0, counted: 0 };
      p.counted += 1;
      if (ok) p.attended += 1;
      perPerson.set(email, p);
    }
    const workshop = sheet.activityType === 'workshop' ? workshops.find((w) => w.id === sheet.activityId) : undefined;
    byActivity.push({
      id: sheet.id,
      title: sheet.title,
      start: sheet.start,
      expected: workshop ? expectedStudents(workshop.audience, active).length : Object.keys(sheet.records).length,
      recorded: Object.keys(sheet.records).length,
      rate: pct(ratio(attended, counted)),
    });
  }
  byActivity.sort((a, b) => a.start.getTime() - b.start.getTime());
  const byProgramAttendance: Record<string, number | null> = {};
  for (const program of programOrder) {
    let attended = 0;
    let counted = 0;
    for (const s of students.filter((p) => p.program === program)) {
      const p = perPerson.get(s.email);
      if (p) {
        attended += p.attended;
        counted += p.counted;
      }
    }
    byProgramAttendance[program] = pct(ratio(attended, counted));
  }
  const lowAttendance: PersonRate[] = [...perPerson.entries()]
    .map(([email, p]) => ({
      email,
      name: nameOf(email),
      teamId: rosterByEmail.get(email)?.teamId ?? null,
      rate: p.counted > 0 ? p.attended / p.counted : 1,
      sessions: p.counted,
    }))
    .filter((p) => p.sessions > 0 && p.rate < edition.attendanceAlertThreshold)
    .sort((a, b) => a.rate - b.rate || a.name.localeCompare(b.name));

  // Evaluations
  const byStatus = Object.fromEntries(EVALUATION_STATUSES.map((s) => [s, 0])) as Record<EvaluationStatus, number>;
  for (const ev of evaluations) byStatus[ev.status] += 1;
  const isValidated = (ev: Evaluation) => ev.locked && (ev.status === 'done' || ev.status === 'team_absent');
  const byStage: DashboardKpis['evaluations']['byStage'] = {
    week: { total: 0, validated: 0 },
    jury: { total: 0, validated: 0 },
  };
  for (const ev of evaluations) {
    byStage[ev.stage].total += 1;
    if (isValidated(ev)) byStage[ev.stage].validated += 1;
  }
  const countable = evaluations.filter((e) => e.status !== 'evaluator_absent');
  const validated = countable.filter(isValidated).length;
  const evaluatorMap = new Map<string, { email: string; name: string; total: number; validated: number }>();
  for (const ev of evaluations) {
    const e = evaluatorMap.get(ev.evaluatorEmail) ?? {
      email: ev.evaluatorEmail,
      name: ev.evaluatorName,
      total: 0,
      validated: 0,
    };
    e.total += 1;
    if (isValidated(ev)) e.validated += 1;
    evaluatorMap.set(ev.evaluatorEmail, e);
  }
  const overdue = evaluations.filter(
    (e) => !e.locked && e.status !== 'evaluator_absent' && e.scheduledAt && e.scheduledAt.getTime() < nowMs,
  ).length;
  const teamsWithoutJury = teams.filter(
    (t) => !evaluations.some((e) => e.teamId === t.id && e.stage === 'jury'),
  ).length;

  // Grades (published results)
  const finals = results.map((r) => r.final).filter((v): v is number => v !== null);
  const passMark = edition.grading.maxGrade / 2;
  const byProgramGrades: Record<string, number | null> = {};
  for (const program of programOrder) {
    const m = mean(results.filter((r) => r.program === program && r.final !== null).map((r) => r.final as number));
    byProgramGrades[program] = m === null ? null : roundTo(m, edition.grading.decimals);
  }
  const teamAverages = teams
    .map((t) => {
      const m = mean(results.filter((r) => r.teamId === t.id && r.final !== null).map((r) => r.final as number));
      return m === null ? null : { teamId: t.id, teamName: t.name, mean: roundTo(m, edition.grading.decimals) };
    })
    .filter((x): x is { teamId: string; teamName: string; mean: number } => x !== null)
    .sort((a, b) => b.mean - a.mean);
  const computedTimes = results.map((r) => r.computedAt?.getTime()).filter((t): t is number => typeof t === 'number');
  const lastComputedAt = computedTimes.length ? new Date(Math.max(...computedTimes)) : null;
  const firstComputed = computedTimes.length ? Math.min(...computedTimes) : null;
  const lastEvaluationChange = Math.max(0, ...evaluations.map((e) => e.updatedAt?.getTime() ?? 0));
  const outdated = firstComputed !== null && lastEvaluationChange > firstComputed;
  const maxGrade = edition.grading.maxGrade;
  const step = maxGrade / 5;
  const r2 = (v: number | null) => (v === null ? null : roundTo(v, edition.grading.decimals));

  // Registration
  const open = isRegistrationOpen(edition, now);
  const deadline = edition.dates.registrationDeadline;
  const daysLeft = deadline ? Math.ceil((deadline.getTime() - nowMs) / DAY) : null;

  const invitationCounts = {
    pending: 0,
    accepted: 0,
    declined: 0,
    cancelled: 0,
    ...countBy(invitations, (i) => i.status),
  } as Record<InvitationStatus, number>;

  const alerts: DashboardAlert[] = [];
  const alert = (code: AlertCode, severity: DashboardAlert['severity'], n: number) => {
    if (n > 0) alerts.push({ code, severity, count: n });
  };
  const registrationOver = !open && edition.phase !== 'setup' && edition.phase !== 'registration';
  alert('students_without_team', registrationOver ? 'danger' : 'info', withoutTeam.length);
  alert('non_compliant_teams', registrationOver ? 'danger' : 'warning', teams.length - compliant);
  alert('teams_without_supervisor', 'warning', teams.filter((t) => !t.supervisorEmail).length);
  alert('teams_without_sheet', registrationOver ? 'warning' : 'info', teams.filter((t) => !sheetComplete(t)).length);
  alert('booking_conflicts', 'danger', conflicts.length);
  alert('teams_over_booking_limit', 'warning', teamsOverLimit);
  alert('low_attendance', 'warning', lowAttendance.length);
  alert('overdue_evaluations', 'danger', overdue);
  alert(
    'teams_without_jury',
    edition.phase === 'challenge' || edition.phase === 'grading' ? 'warning' : 'info',
    teams.length > 0 ? teamsWithoutJury : 0,
  );
  alert('inactive_accounts', 'info', students.length - students.filter((s) => s.uid).length);
  alert('results_outdated', 'warning', outdated ? 1 : 0);
  alert('pending_invitations_after_deadline', 'info', registrationOver ? invitationCounts.pending : 0);
  const order = { danger: 0, warning: 1, info: 2 };
  alerts.sort((a, b) => order[a.severity] - order[b.severity]);

  return {
    phase: edition.phase,
    registration: { open, deadline, daysLeft },
    people: {
      students: students.length,
      byProgram: countBy(students, (s) => s.program ?? '?'),
      activated: students.filter((s) => s.uid).length,
      activationRate: pct(ratio(students.filter((s) => s.uid).length, students.length)),
      withTeam: withTeam.length,
      withoutTeam: withoutTeam.length,
      withoutTeamByProgram: countBy(withoutTeam, (s) => s.program ?? '?'),
      staffByRole,
    },
    teams: {
      total: teams.length,
      compliant,
      incomplete,
      nonCompliant: teams.length - compliant,
      complianceRate: pct(ratio(compliant, teams.length)),
      avgSize: teams.length ? roundTo(teams.reduce((s, t) => s + t.memberEmails.length, 0) / teams.length, 2) : null,
      sizeDistribution: countBy(teams, (t) => String(t.memberEmails.length)),
      compositionDistribution: countBy(teams, (t) => compositionLabel(t, programOrder)),
      issueCounts,
      withSupervisor: teams.filter((t) => !!t.supervisorEmail).length,
      sheetComplete: teams.filter(sheetComplete).length,
      autoAssigned: teams.filter((t) => t.autoAssigned).length,
      finalists: teams.filter((t) => t.finalist).length,
      prizesAwarded: teams.filter((t) => t.prizeRank !== null).length,
      depositByStatus,
    },
    supervisorLoad,
    invitations: invitationCounts,
    workshops: {
      total: workshops.length,
      upcoming: upcomingWorkshops.length,
      past: workshops.length - upcomingWorkshops.length,
      hoursPlanned: roundTo(
        workshops.reduce((s, w) => s + (w.end.getTime() - w.start.getTime()) / 3_600_000, 0),
        1,
      ),
      byKind: countBy(workshops, (w) => w.kind),
      next: upcomingWorkshops[0] ?? null,
    },
    slots: {
      total: slots.length,
      booked: slots.filter((s) => s.booked).length,
      free: slots.filter((s) => !s.booked).length,
      upcomingFree: slots.filter((s) => !s.booked && s.start.getTime() > nowMs).length,
      bookingRate: pct(ratio(slots.filter((s) => s.booked).length, slots.length)),
      teamsWithBooking,
      teamsWithoutBooking: teams.length - teamsWithBooking,
      bookingsPerTeam,
      teamsOverLimit,
      byExpert: [...experts.values()].sort((a, b) => a.name.localeCompare(b.name)),
      byDay: [...slotDays.values()].sort((a, b) => a.day.getTime() - b.day.getTime()),
      conflicts,
    },
    attendance: {
      sheets: attendance.length,
      ...totals,
      rate: pct(ratio(totals.present + totals.late, totals.present + totals.late + totals.absent)),
      byActivity,
      byProgram: byProgramAttendance,
      lowAttendance,
    },
    evaluations: {
      total: evaluations.length,
      byStatus,
      byStage,
      locked: evaluations.filter((e) => e.locked).length,
      validated,
      countable: countable.length,
      completionRate: pct(ratio(validated, countable.length)),
      overdue,
      teamsWithoutJury,
      evaluatorLoad: [...evaluatorMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    },
    grades: {
      published: results.length,
      complete: results.filter((r) => r.status === 'complete').length,
      incomplete: results.filter((r) => r.status === 'incomplete').length,
      mean: r2(mean(finals)),
      median: r2(median(finals)),
      min: finals.length ? Math.min(...finals) : null,
      max: finals.length ? Math.max(...finals) : null,
      passRate: pct(ratio(finals.filter((f) => f >= passMark).length, finals.length)),
      distribution: histogram(
        finals,
        [0, step, 2 * step, 3 * step, 4 * step, maxGrade].map((x) => roundTo(x, 2)),
      ),
      byProgram: byProgramGrades,
      teamAverages,
      lastComputedAt,
      outdated,
    },
    alerts,
  };
}
