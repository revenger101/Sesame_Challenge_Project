import type {
  Criterion,
  Evaluation,
  EvaluationStage,
  GradingConfig,
  GradingWeights,
  ProgramId,
  ScoreMap,
  StudentResult,
  Team,
} from './models';
import { mean, roundTo } from './stats';

/**
 * Grade calculation (cahier des charges, section 8.3).
 *
 *  - Every score is entered out of `maxGrade` (20).
 *  - Group grade and individual grade are weighted means of their criteria.
 *    An optional criterion set to null ("not applicable") is left out and the
 *    other weights are renormalised.
 *  - Stage grade = 0.40 × individual + 0.60 × group.
 *  - Several evaluators on the same stage → simple mean of the validated stage grades.
 *  - Final before bonus = 0.30 × week average + 0.70 × mini-jury grade.
 *  - Prize bonus (1st +1.5, 2nd +1, 3rd +0.5) then cap at `maxGrade`.
 *
 * Only locked (validated) evaluations count. Values are kept at full precision
 * and rounded once, on output, to `decimals`.
 */

export const VALIDATED_STATUSES = ['done', 'team_absent'] as const;

/** Weighted mean of the criteria, or null while a criterion is still missing. */
export function weightedScore(scores: ScoreMap | undefined, criteria: readonly Criterion[]): number | null {
  let total = 0;
  let weights = 0;
  for (const c of criteria) {
    const value = scores?.[c.id];
    if (value === undefined) return null;
    if (value === null) {
      if (c.optional) continue;
      return null;
    }
    total += c.weight * value;
    weights += c.weight;
  }
  return weights > 0 ? total / weights : null;
}

export function stageGrade(individual: number, group: number, w: Pick<GradingWeights, 'individual' | 'group'>): number {
  const totalWeight = w.individual + w.group;
  return totalWeight > 0 ? (w.individual * individual + w.group * group) / totalWeight : 0;
}

export function finalBeforeBonus(weekAvg: number, jury: number, w: Pick<GradingWeights, 'week' | 'jury'>): number {
  const totalWeight = w.week + w.jury;
  return totalWeight > 0 ? (w.week * weekAvg + w.jury * jury) / totalWeight : 0;
}

export function prizeBonus(prizeRank: number | null | undefined, grading: Pick<GradingConfig, 'prizes'>): number {
  if (prizeRank === null || prizeRank === undefined) return 0;
  return grading.prizes.find((p) => p.rank === prizeRank)?.bonus ?? 0;
}

export type EvaluationIssueCode = 'missing_group' | 'missing_individual' | 'out_of_range' | 'no_members';

export interface EvaluationIssue {
  code: EvaluationIssueCode;
  criterionId?: string;
  email?: string;
}

function scoreIssues(
  scores: ScoreMap | undefined,
  criteria: readonly Criterion[],
  maxGrade: number,
  missing: EvaluationIssueCode,
  email?: string,
): EvaluationIssue[] {
  const issues: EvaluationIssue[] = [];
  for (const c of criteria) {
    const v = scores?.[c.id];
    if (v === undefined || (v === null && !c.optional)) {
      issues.push({ code: missing, criterionId: c.id, email });
    } else if (v !== null && (!Number.isFinite(v) || v < 0 || v > maxGrade)) {
      issues.push({ code: 'out_of_range', criterionId: c.id, email });
    }
  }
  return issues;
}

/** Everything that must be true before an evaluator can validate (and lock) an evaluation. */
export function validateEvaluation(
  ev: Pick<Evaluation, 'status' | 'groupScores' | 'individualScores' | 'members'>,
  grading: GradingConfig,
): EvaluationIssue[] {
  if (ev.status === 'team_absent' || ev.status === 'evaluator_absent') return [];
  const emails = Object.keys(ev.members);
  if (emails.length === 0) return [{ code: 'no_members' }];
  const issues = scoreIssues(ev.groupScores, grading.groupCriteria, grading.maxGrade, 'missing_group');
  for (const email of emails) {
    const ind = ev.individualScores[email];
    if (ind?.absent) continue;
    issues.push(
      ...scoreIssues(ind?.criteria, grading.individualCriteria, grading.maxGrade, 'missing_individual', email),
    );
  }
  return issues;
}

export type StageOutcome =
  | { kind: 'graded'; grade: number; individual: number; group: number }
  | { kind: 'absent'; group: number | null }
  | { kind: 'missing' }
  | { kind: 'pending' }
  | { kind: 'ignored' };

/**
 * A score off the scale. The form and the rules keep scores within it, but the rules cannot afford
 * to check every student's scores: a grid holding one (written around the app) never counts.
 */
function offScale(scores: ScoreMap | undefined, maxGrade: number): boolean {
  return Object.values(scores ?? {}).some(
    (v) => v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > maxGrade),
  );
}

/** What one evaluation says about one student. */
export function stageOutcome(ev: Evaluation, email: string, grading: GradingConfig): StageOutcome {
  if (ev.status === 'evaluator_absent') return { kind: 'ignored' };
  if (!ev.locked || !(VALIDATED_STATUSES as readonly string[]).includes(ev.status)) return { kind: 'pending' };
  if (ev.status === 'team_absent') return { kind: 'absent', group: null };
  const ind = ev.individualScores[email];
  if (!ind) return { kind: 'missing' };
  if (offScale(ev.groupScores, grading.maxGrade) || offScale(ind.criteria, grading.maxGrade))
    return { kind: 'missing' };
  const group = weightedScore(ev.groupScores, grading.groupCriteria);
  if (ind.absent) return { kind: 'absent', group };
  const individual = weightedScore(ind.criteria, grading.individualCriteria);
  if (group === null || individual === null) return { kind: 'missing' };
  return { kind: 'graded', grade: stageGrade(individual, group, grading.weights), individual, group };
}

/** Grade counted for an absence, or null when the evaluation is left out. */
function absentGrade(group: number | null, grading: GradingConfig): number | null {
  switch (grading.absentPolicy) {
    case 'exclude':
      return null;
    case 'zeroIndividual':
      return stageGrade(0, group ?? 0, grading.weights);
    case 'zeroStage':
      return 0;
  }
}

export interface StudentInput {
  email: string;
  firstName: string;
  lastName: string;
  program: ProgramId | null;
}

export type ResultIssue =
  'missing_jury' | 'missing_week' | 'pending_evaluations' | 'absent_week' | 'absent_jury' | 'missing_scores';

export function computeStudentResult(
  student: StudentInput,
  team: Pick<Team, 'id' | 'name' | 'prizeRank'>,
  evaluations: readonly Evaluation[],
  grading: GradingConfig,
): StudentResult {
  const grades: Record<EvaluationStage, number[]> = { week: [], jury: [] };
  const issues = new Set<ResultIssue>();

  for (const ev of evaluations) {
    if (ev.teamId !== team.id) continue;
    const outcome = stageOutcome(ev, student.email, grading);
    switch (outcome.kind) {
      case 'graded':
        grades[ev.stage].push(outcome.grade);
        break;
      case 'absent': {
        issues.add(ev.stage === 'week' ? 'absent_week' : 'absent_jury');
        const g = absentGrade(outcome.group, grading);
        if (g !== null) grades[ev.stage].push(g);
        break;
      }
      case 'missing':
        issues.add('missing_scores');
        break;
      case 'pending':
        issues.add('pending_evaluations');
        break;
      case 'ignored':
        break;
    }
  }

  const weekRaw = mean(grades.week);
  const juryRaw = mean(grades.jury);
  let beforeBonusRaw: number | null = null;
  if (juryRaw === null) {
    issues.add('missing_jury');
  } else if (weekRaw === null) {
    issues.add('missing_week');
    beforeBonusRaw = grading.missingWeekPolicy === 'juryOnly' ? juryRaw : finalBeforeBonus(0, juryRaw, grading.weights);
  } else {
    beforeBonusRaw = finalBeforeBonus(weekRaw, juryRaw, grading.weights);
  }

  const bonus = prizeBonus(team.prizeRank, grading);
  const finalRaw = beforeBonusRaw === null ? null : Math.min(grading.maxGrade, beforeBonusRaw + bonus);
  const r = (v: number | null) => (v === null ? null : roundTo(v, grading.decimals));
  const complete = finalRaw !== null && !issues.has('pending_evaluations') && !issues.has('missing_scores');

  return {
    email: student.email,
    firstName: student.firstName,
    lastName: student.lastName,
    program: student.program,
    teamId: team.id,
    teamName: team.name,
    weekGrades: grades.week.map((g) => roundTo(g, grading.decimals)),
    weekAvg: r(weekRaw),
    juryGrade: r(juryRaw),
    finalBeforeBonus: r(beforeBonusRaw),
    bonus,
    final: r(finalRaw),
    status: complete ? 'complete' : 'incomplete',
    issues: [...issues],
  };
}

/** Results for every member of every team. */
export function computeResults(
  teams: readonly Pick<Team, 'id' | 'name' | 'prizeRank' | 'members'>[],
  evaluations: readonly Evaluation[],
  grading: GradingConfig,
): StudentResult[] {
  const byTeam = new Map<string, Evaluation[]>();
  for (const ev of evaluations) byTeam.set(ev.teamId, [...(byTeam.get(ev.teamId) ?? []), ev]);
  return teams.flatMap((team) =>
    Object.entries(team.members).map(([email, m]) =>
      computeStudentResult({ email, ...m }, team, byTeam.get(team.id) ?? [], grading),
    ),
  );
}

export interface TeamRanking {
  teamId: string;
  teamName: string;
  juryGroup: number | null;
  weekGroup: number | null;
  validatedJury: number;
}

/** Teams ordered by validated mini-jury group grade: a basis for choosing finalists. */
export function rankTeams(
  teams: readonly Pick<Team, 'id' | 'name'>[],
  evaluations: readonly Evaluation[],
  grading: GradingConfig,
): TeamRanking[] {
  const groupOf = (teamId: string, stage: EvaluationStage) =>
    evaluations
      .filter((e) => e.teamId === teamId && e.stage === stage && e.locked && e.status === 'done')
      .map((e) => weightedScore(e.groupScores, grading.groupCriteria))
      .filter((g): g is number => g !== null);

  return teams
    .map((t) => {
      const jury = groupOf(t.id, 'jury');
      const week = groupOf(t.id, 'week');
      const juryMean = mean(jury);
      const weekMean = mean(week);
      return {
        teamId: t.id,
        teamName: t.name,
        juryGroup: juryMean === null ? null : roundTo(juryMean, grading.decimals),
        weekGroup: weekMean === null ? null : roundTo(weekMean, grading.decimals),
        validatedJury: jury.length,
      };
    })
    .sort(
      (a, b) =>
        (b.juryGroup ?? -1) - (a.juryGroup ?? -1) ||
        (b.weekGroup ?? -1) - (a.weekGroup ?? -1) ||
        a.teamName.localeCompare(b.teamName),
    );
}
