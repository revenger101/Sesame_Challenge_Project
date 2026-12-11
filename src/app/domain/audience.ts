import type { Audience, ProgramId, Role, RosterEntry, Team, Workshop } from './models';

export interface ViewerContext {
  email: string;
  roles: readonly string[];
  program: ProgramId | null;
  teamId: string | null;
  /** Teams the viewer supervises (supervisor role). */
  supervisedTeamIds?: readonly string[];
}

const STAFF_LIKE: readonly Role[] = ['coordinator', 'supervisor', 'evaluator', 'expert'];

/** Programs present in a team, used to resolve `programs` audiences for team activities. */
export function teamPrograms(team: Pick<Team, 'members'>): ProgramId[] {
  return [
    ...new Set(
      Object.values(team.members)
        .map((m) => m.program)
        .filter((p): p is string => !!p),
    ),
  ];
}

/** Does this activity concern a student of `program` in team `teamId`? */
export function audienceIncludesStudent(a: Audience, program: ProgramId | null, teamId: string | null): boolean {
  switch (a.type) {
    case 'all':
      return true;
    case 'programs':
      return !!program && a.programs.includes(program);
    case 'teams':
      return !!teamId && a.teamIds.includes(teamId);
    case 'staff':
      return false;
  }
}

/** Does this activity concern at least one member of the team? Used for booking conflicts. */
export function audienceIncludesTeam(a: Audience, team: Pick<Team, 'id' | 'members'>): boolean {
  switch (a.type) {
    case 'all':
      return true;
    case 'programs':
      return teamPrograms(team).some((p) => a.programs.includes(p));
    case 'teams':
      return a.teamIds.includes(team.id);
    case 'staff':
      return false;
  }
}

/** Whether a workshop appears in the viewer's personal calendar. */
export function workshopVisibleTo(w: Pick<Workshop, 'audience'>, viewer: ViewerContext): boolean {
  if (viewer.roles.includes('admin') || viewer.roles.includes('coordinator')) return true;
  if (viewer.roles.includes('student') && audienceIncludesStudent(w.audience, viewer.program, viewer.teamId)) {
    return true;
  }
  const isStaffLike = viewer.roles.some((r) => (STAFF_LIKE as readonly string[]).includes(r));
  if (isStaffLike && (w.audience.type === 'all' || w.audience.type === 'staff')) return true;
  if (w.audience.type === 'teams' && viewer.supervisedTeamIds?.some((t) => w.audience.teamIds.includes(t))) {
    return true;
  }
  return false;
}

/**
 * Who hears about a workshop (creation, change, cancellation, reminder): the
 * expected students, the coordinators, the whole pedagogical team for `all` and
 * `staff` audiences, and the supervisors of the targeted teams.
 */
export function workshopRecipients(
  audience: Audience,
  roster: readonly RosterEntry[],
  teams: readonly Pick<Team, 'id' | 'supervisorEmail'>[] = [],
): string[] {
  const students = expectedStudents(audience, roster).map((p) => p.email);
  const staff = roster
    .filter((p) => p.active && p.roles.some((r) => (STAFF_LIKE as readonly string[]).includes(r)))
    .filter((p) => audience.type === 'all' || audience.type === 'staff' || p.roles.includes('coordinator'))
    .map((p) => p.email);
  const supervisors =
    audience.type === 'teams'
      ? teams
          .filter((t) => audience.teamIds.includes(t.id) && t.supervisorEmail)
          .map((t) => t.supervisorEmail as string)
      : [];
  return [...new Set([...students, ...staff, ...supervisors])];
}

/** Students (by email) expected at an activity, for attendance sheets. */
export function expectedStudents<
  T extends {
    email: string;
    program: ProgramId | null;
    teamId: string | null;
    roles: readonly string[];
    active: boolean;
  },
>(audience: Audience, roster: readonly T[]): T[] {
  return roster.filter(
    (p) => p.active && p.roles.includes('student') && audienceIncludesStudent(audience, p.program, p.teamId),
  );
}
