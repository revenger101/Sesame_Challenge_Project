import { defaultEdition } from '../edition-defaults';
import type { Edition, Evaluation, GradingConfig, RosterEntry, Team, TeamMember } from '../models';

export function edition(overrides: Partial<Edition> = {}): Edition {
  return { id: 'e2027', ...defaultEdition(2027), ...overrides };
}

/** Simple grading config: two group criteria, one individual criterion. */
export function grading(overrides: Partial<GradingConfig> = {}): GradingConfig {
  return {
    ...defaultEdition(2027).grading,
    groupCriteria: [
      { id: 'g1', label: 'G1', weight: 1, optional: false },
      { id: 'g2', label: 'G2', weight: 1, optional: true },
    ],
    individualCriteria: [{ id: 'i1', label: 'I1', weight: 1, optional: false }],
    ...overrides,
  };
}

export function member(program: string | null, first = 'Prénom', last = 'Nom'): TeamMember {
  return { firstName: first, lastName: last, program };
}

export function team(id: string, members: Record<string, TeamMember>, overrides: Partial<Team> = {}): Team {
  const emails = Object.keys(members);
  const programCounts: Record<string, number> = {};
  for (const m of Object.values(members)) if (m.program) programCounts[m.program] = (programCounts[m.program] ?? 0) + 1;
  return {
    id,
    name: `Équipe ${id}`,
    memberEmails: emails,
    members,
    programCounts,
    createdByEmail: emails[0] ?? 'x@x.tn',
    supervisorEmail: null,
    supervisorName: null,
    evaluatorEmails: [],
    sheet: { title: '', need: '', solution: '', moodleUrl: '' },
    depositStatus: null,
    finalist: false,
    prizeRank: null,
    autoAssigned: false,
    ...overrides,
  };
}

export function evaluation(overrides: Partial<Evaluation> & Pick<Evaluation, 'id' | 'stage' | 'teamId'>): Evaluation {
  return {
    teamName: 'Équipe',
    evaluatorEmail: 'jury@sesame.com.tn',
    evaluatorName: 'Jury',
    status: 'done',
    locked: true,
    groupScores: {},
    individualScores: {},
    members: {},
    scheduledAt: null,
    room: '',
    validatedAt: null,
    revision: 0,
    ...overrides,
  };
}

export function person(email: string, overrides: Partial<RosterEntry> = {}): RosterEntry {
  return {
    email,
    firstName: 'Prénom',
    lastName: email.split('@')[0],
    program: 'ING4',
    roles: ['student'],
    uid: null,
    teamId: null,
    active: true,
    ...overrides,
  };
}
