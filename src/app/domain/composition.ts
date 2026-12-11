import type { CompositionRule, ProgramId, TeamRules } from './models';

/** Anything with a program: roster entries, team members, auto-assignment candidates. */
export interface HasProgram {
  program: ProgramId | null;
}

export type CompositionIssueCode =
  | 'too_small'
  | 'too_large'
  | 'program_below_min'
  | 'program_above_max'
  | 'program_not_allowed'
  | 'program_unknown'
  | 'mixed_isolated';

export interface CompositionIssue {
  code: CompositionIssueCode;
  program?: ProgramId;
  actual?: number;
  limit?: number;
}

export interface CompositionReport {
  size: number;
  counts: Record<ProgramId, number>;
  /** Team of an isolated program (e.g. ISIPA), checked against `isolatedTeamSize`. */
  isolatedProgram: ProgramId | null;
  /** No rule is broken. */
  compliant: boolean;
  /** Only minimums are unmet: more members can still fix it. */
  incompleteOnly: boolean;
  issues: CompositionIssue[];
}

export function programCounts(members: Iterable<HasProgram>): Record<ProgramId, number> {
  const counts: Record<ProgramId, number> = {};
  for (const m of members) {
    const key = m.program ?? '';
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function rangeIssues(
  actual: number,
  rule: CompositionRule,
  below: CompositionIssueCode,
  above: CompositionIssueCode,
  program?: ProgramId,
): CompositionIssue[] {
  if (actual < rule.min) return [{ code: below, program, actual, limit: rule.min }];
  if (actual > rule.max) return [{ code: above, program, actual, limit: rule.max }];
  return [];
}

/**
 * Checks a team against the edition's composition rules.
 * A team that contains a student of an isolated program must contain only that program.
 */
export function checkComposition(members: readonly HasProgram[], rules: TeamRules): CompositionReport {
  const counts = programCounts(members);
  const size = members.length;
  const issues: CompositionIssue[] = [];

  if (counts['']) {
    issues.push({ code: 'program_unknown', actual: counts[''] });
  }

  const presentIsolated = rules.isolatedPrograms.filter((p) => (counts[p] ?? 0) > 0);
  let isolatedProgram: ProgramId | null = null;

  if (presentIsolated.length > 0) {
    isolatedProgram = presentIsolated[0];
    const others = Object.keys(counts).filter((p) => p !== isolatedProgram && p !== '');
    if (presentIsolated.length > 1 || others.length > 0) {
      issues.push({ code: 'mixed_isolated', program: isolatedProgram });
    }
    issues.push(...rangeIssues(size, rules.isolatedTeamSize, 'too_small', 'too_large'));
  } else {
    issues.push(...rangeIssues(size, { min: rules.minSize, max: rules.maxSize }, 'too_small', 'too_large'));
    for (const [program, rule] of Object.entries(rules.composition)) {
      issues.push(...rangeIssues(counts[program] ?? 0, rule, 'program_below_min', 'program_above_max', program));
    }
    for (const program of Object.keys(counts)) {
      if (program !== '' && !(program in rules.composition)) {
        issues.push({ code: 'program_not_allowed', program, actual: counts[program] });
      }
    }
  }

  const incompleteCodes: CompositionIssueCode[] = ['too_small', 'program_below_min'];
  return {
    size,
    counts,
    isolatedProgram,
    compliant: issues.length === 0,
    incompleteOnly: issues.length > 0 && issues.every((i) => incompleteCodes.includes(i.code)),
    issues,
  };
}

export type JoinCheck = { ok: true } | { ok: false; issue: CompositionIssue };

/**
 * Whether a student of `program` may join a team without breaking a maximum.
 * Minimums are ignored here: teams are allowed to be incomplete while forming.
 */
export function canJoin(members: readonly HasProgram[], program: ProgramId | null, rules: TeamRules): JoinCheck {
  if (!program) return { ok: false, issue: { code: 'program_unknown' } };
  const counts = programCounts(members);
  const size = members.length + 1;
  const isolatedInTeam = rules.isolatedPrograms.find((p) => (counts[p] ?? 0) > 0) ?? null;
  const joinerIsolated = rules.isolatedPrograms.includes(program);

  if (members.length > 0 && (isolatedInTeam !== null || joinerIsolated) && isolatedInTeam !== program) {
    return { ok: false, issue: { code: 'mixed_isolated', program } };
  }
  if (joinerIsolated) {
    return size > rules.isolatedTeamSize.max
      ? { ok: false, issue: { code: 'too_large', actual: size, limit: rules.isolatedTeamSize.max } }
      : { ok: true };
  }
  if (size > rules.maxSize) {
    return { ok: false, issue: { code: 'too_large', actual: size, limit: rules.maxSize } };
  }
  const rule = rules.composition[program];
  if (!rule) return { ok: false, issue: { code: 'program_not_allowed', program } };
  const next = (counts[program] ?? 0) + 1;
  if (next > rule.max) {
    return { ok: false, issue: { code: 'program_above_max', program, actual: next, limit: rule.max } };
  }
  return { ok: true };
}

/** Remaining room per program in a mixed team (0 when full). */
export function remainingCapacity(members: readonly HasProgram[], rules: TeamRules): Record<ProgramId, number> {
  const counts = programCounts(members);
  const roomBySize = Math.max(0, rules.maxSize - members.length);
  const out: Record<ProgramId, number> = {};
  for (const [program, rule] of Object.entries(rules.composition)) {
    out[program] = Math.min(roomBySize, Math.max(0, rule.max - (counts[program] ?? 0)));
  }
  return out;
}
