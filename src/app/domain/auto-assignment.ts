import { checkComposition, type CompositionReport } from './composition';
import { seededRandom, shuffle } from './ids';
import type { ProgramId, TeamMember, TeamRules } from './models';

/**
 * Auto-assignment of students without a team (spec 4.2: "seules les personnes
 * sans équipe sont affectées automatiquement"). Existing members never move.
 *
 * Strategy, for mixed programs:
 *  1. Deficits: complete existing teams up to each program minimum, scarcest
 *     program first, teams closest to compliance first (maximises compliant teams).
 *  2. New teams: build as many teams as the remaining students allow, each
 *     receiving exactly the per-program minimums.
 *  3. Spread: place the remaining students where their program has room,
 *     always in the team with the fewest students of that program, then the
 *     smallest team (96 ING4 + 42 LM3 → 18 teams with 2 LM3 and 6 with 1).
 *  4. Leftovers: if `forcePlacement`, put the rest in the smallest teams even
 *     past a maximum (the preview flags those teams); otherwise report them.
 * Isolated programs (e.g. ISIPA) are grouped in their own teams.
 */

export interface Candidate extends TeamMember {
  email: string;
}

export interface ExistingTeam {
  id: string;
  name: string;
  members: Candidate[];
}

export interface AutoAssignOptions {
  createTeams: boolean;
  forcePlacement: boolean;
  newTeamPrefix: string;
  seed: number;
}

export interface PlannedTeam {
  /** Existing team id, or a temporary id `new-N` for teams to create. */
  id: string;
  name: string;
  isNew: boolean;
  members: Candidate[];
  added: Candidate[];
  report: CompositionReport;
}

export type UnplacedReason = 'no_program' | 'program_not_allowed' | 'no_capacity';

export interface AutoAssignPlan {
  teams: PlannedTeam[];
  assignments: { email: string; teamId: string; teamName: string; isNew: boolean }[];
  unplaced: { candidate: Candidate; reason: UnplacedReason }[];
  stats: {
    candidates: number;
    placed: number;
    newTeams: number;
    compliantBefore: number;
    compliantAfter: number;
  };
}

interface WorkTeam {
  id: string;
  name: string;
  isNew: boolean;
  members: Candidate[];
  added: Candidate[];
  isolated: ProgramId | null;
}

const count = (t: WorkTeam, program: ProgramId) => t.members.filter((m) => m.program === program).length;

function deficit(t: WorkTeam, rules: TeamRules): number {
  let d = 0;
  for (const [program, rule] of Object.entries(rules.composition)) {
    d += Math.max(0, rule.min - count(t, program));
  }
  return d + Math.max(0, rules.minSize - t.members.length - d);
}

function place(team: WorkTeam, c: Candidate) {
  team.members.push(c);
  team.added.push(c);
}

export function planAutoAssignment(
  teams: readonly ExistingTeam[],
  candidates: readonly Candidate[],
  rules: TeamRules,
  options: AutoAssignOptions,
): AutoAssignPlan {
  const random = seededRandom(options.seed);
  const unplaced: AutoAssignPlan['unplaced'] = [];
  const pools = new Map<ProgramId, Candidate[]>();

  const sorted = [...candidates].sort((a, b) => a.email.localeCompare(b.email));
  for (const c of shuffle(sorted, random)) {
    if (!c.program) {
      unplaced.push({ candidate: c, reason: 'no_program' });
    } else if (!(c.program in rules.composition) && !rules.isolatedPrograms.includes(c.program)) {
      unplaced.push({ candidate: c, reason: 'program_not_allowed' });
    } else {
      pools.set(c.program, [...(pools.get(c.program) ?? []), c]);
    }
  }

  const work: WorkTeam[] = teams.map((t) => ({
    id: t.id,
    name: t.name,
    isNew: false,
    members: [...t.members],
    added: [],
    isolated: rules.isolatedPrograms.find((p) => t.members.some((m) => m.program === p)) ?? null,
  }));

  const compliantBefore = work.filter((t) => checkComposition(t.members, rules).compliant).length;
  const usedNames = new Set(teams.map((t) => t.name.trim().toLowerCase()));
  let newCounter = 0;
  const createTeam = (isolated: ProgramId | null): WorkTeam => {
    let n = 0;
    let name: string;
    do {
      n += 1;
      name = `${options.newTeamPrefix} ${n}`;
    } while (usedNames.has(name.toLowerCase()));
    usedNames.add(name.toLowerCase());
    newCounter += 1;
    const team: WorkTeam = { id: `new-${newCounter}`, name, isNew: true, members: [], added: [], isolated };
    work.push(team);
    return team;
  };

  const mixedPrograms = Object.keys(rules.composition).filter((p) => !rules.isolatedPrograms.includes(p));
  const mixedTeams = () => work.filter((t) => t.isolated === null);
  const take = (program: ProgramId) => pools.get(program)?.shift();
  const left = (program: ProgramId) => pools.get(program)?.length ?? 0;

  // 1. Deficits, scarcest program first.
  const totalDeficit = (program: ProgramId) =>
    mixedTeams().reduce((s, t) => s + Math.max(0, rules.composition[program].min - count(t, program)), 0);
  const byScarcity = [...mixedPrograms].sort((a, b) => {
    const ra = left(a) / Math.max(1, totalDeficit(a));
    const rb = left(b) / Math.max(1, totalDeficit(b));
    return ra - rb || a.localeCompare(b);
  });
  for (const program of byScarcity) {
    const rule = rules.composition[program];
    const targets = mixedTeams()
      .filter((t) => count(t, program) < rule.min && t.members.length < rules.maxSize)
      .sort(
        (a, b) =>
          deficit(a, rules) - deficit(b, rules) || b.members.length - a.members.length || a.name.localeCompare(b.name),
      );
    for (const team of targets) {
      while (count(team, program) < rule.min && team.members.length < rules.maxSize && left(program) > 0) {
        place(team, take(program)!);
      }
    }
  }

  // 2. New mixed teams, each seeded with the per-program minimums.
  if (options.createTeams) {
    const required = mixedPrograms.filter((p) => rules.composition[p].min > 0);
    const possible =
      required.length === 0 ? 0 : Math.min(...required.map((p) => Math.floor(left(p) / rules.composition[p].min)));
    for (let i = 0; i < possible; i++) {
      const team = createTeam(null);
      for (const program of required) {
        for (let k = 0; k < rules.composition[program].min; k++) place(team, take(program)!);
      }
    }
  }

  // 3. Spread the remaining students where their program still has room.
  for (const program of mixedPrograms) {
    const rule = rules.composition[program];
    while (left(program) > 0) {
      const target = mixedTeams()
        .filter((t) => count(t, program) < rule.max && t.members.length < rules.maxSize)
        .sort(
          (a, b) =>
            count(a, program) - count(b, program) ||
            a.members.length - b.members.length ||
            a.name.localeCompare(b.name),
        )[0];
      if (!target) break;
      place(target, take(program)!);
    }
  }

  // Isolated programs: complete their teams, then create new ones of balanced size.
  for (const program of rules.isolatedPrograms) {
    const size = rules.isolatedTeamSize;
    const own = () => work.filter((t) => t.isolated === program);
    for (const team of own().sort((a, b) => b.members.length - a.members.length)) {
      while (team.members.length < size.min && left(program) > 0) place(team, take(program)!);
    }
    if (options.createTeams && left(program) >= size.min && size.max > 0) {
      const nTeams = Math.ceil(left(program) / size.max);
      const created = Array.from({ length: nTeams }, () => createTeam(program));
      let i = 0;
      while (left(program) > 0) place(created[i++ % nTeams], take(program)!);
    }
    while (left(program) > 0) {
      const target = own()
        .filter((t) => t.members.length < size.max)
        .sort((a, b) => a.members.length - b.members.length || a.name.localeCompare(b.name))[0];
      if (!target) break;
      place(target, take(program)!);
    }
  }

  // 4. Leftovers.
  for (const [program, pool] of pools) {
    while (pool.length > 0) {
      const isolated = rules.isolatedPrograms.includes(program);
      const candidatesTeams = work.filter((t) => (isolated ? t.isolated === program : t.isolated === null));
      if (options.forcePlacement && (candidatesTeams.length > 0 || options.createTeams)) {
        const target =
          candidatesTeams.sort((a, b) => a.members.length - b.members.length || a.name.localeCompare(b.name))[0] ??
          createTeam(isolated ? program : null);
        place(target, pool.shift()!);
      } else {
        unplaced.push({ candidate: pool.shift()!, reason: 'no_capacity' });
      }
    }
  }

  const planned: PlannedTeam[] = work
    .filter((t) => t.added.length > 0 || !t.isNew)
    .map((t) => ({
      id: t.id,
      name: t.name,
      isNew: t.isNew,
      members: t.members,
      added: t.added,
      report: checkComposition(t.members, rules),
    }));

  const assignments = planned.flatMap((t) =>
    t.added.map((c) => ({ email: c.email, teamId: t.id, teamName: t.name, isNew: t.isNew })),
  );

  return {
    teams: planned,
    assignments,
    unplaced,
    stats: {
      candidates: candidates.length,
      placed: assignments.length,
      newTeams: planned.filter((t) => t.isNew).length,
      compliantBefore,
      compliantAfter: planned.filter((t) => t.report.compliant).length,
    },
  };
}
