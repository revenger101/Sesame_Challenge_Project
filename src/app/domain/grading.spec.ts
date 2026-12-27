import {
  computeResults,
  computeStudentResult,
  finalBeforeBonus,
  prizeBonus,
  rankTeams,
  stageGrade,
  validateEvaluation,
  weightedScore,
} from './grading';
import { evaluation, grading, member, team } from './testing/fixtures';

const A = 'a@sesame.com.tn';
const B = 'b@sesame.com.tn';
const W = { individual: 0.4, group: 0.6, week: 0.3, jury: 0.7 };

describe('weightedScore', () => {
  const criteria = [
    { id: 'x', label: 'x', weight: 2, optional: false },
    { id: 'y', label: 'y', weight: 1, optional: true },
  ];

  it('computes a weighted mean', () => {
    expect(weightedScore({ x: 12, y: 18 }, criteria)).toBeCloseTo((2 * 12 + 18) / 3, 10);
  });

  it('drops a not-applicable optional criterion and renormalises', () => {
    expect(weightedScore({ x: 12, y: null }, criteria)).toBe(12);
  });

  it('is incomplete while a criterion is missing or a required one is null', () => {
    expect(weightedScore({ x: 12 }, criteria)).toBeNull();
    expect(weightedScore({ x: null, y: 10 }, criteria)).toBeNull();
    expect(weightedScore(undefined, criteria)).toBeNull();
  });
});

describe('formulas of section 8.3', () => {
  it('stage grade = 0.40 individual + 0.60 group', () => {
    expect(stageGrade(14, 16, W)).toBeCloseTo(15.2, 10);
  });

  it('final before bonus = 0.30 week + 0.70 jury', () => {
    expect(finalBeforeBonus(14.1, 16.2, W)).toBeCloseTo(15.57, 10);
  });

  it('prize bonus follows the configured ranks', () => {
    const g = grading();
    expect(prizeBonus(1, g)).toBe(1.5);
    expect(prizeBonus(2, g)).toBe(1);
    expect(prizeBonus(3, g)).toBe(0.5);
    expect(prizeBonus(4, g)).toBe(0);
    expect(prizeBonus(null, g)).toBe(0);
  });
});

describe('computeStudentResult (worked example)', () => {
  const g = grading();
  const t = team('t1', { [A]: member('ING4', 'Amel', 'Ben Ali'), [B]: member('LM3') }, { prizeRank: 1 });
  const members = t.members;
  const evaluations = [
    // Week evaluator 1: individual 14, group 16 → 15.2
    evaluation({
      id: 'w1',
      stage: 'week',
      teamId: 't1',
      members,
      groupScores: { g1: 16, g2: null },
      individualScores: { [A]: { criteria: { i1: 14 }, absent: false }, [B]: { criteria: { i1: 10 }, absent: false } },
    }),
    // Week evaluator 2: individual 13, group 13 → 13.0
    evaluation({
      id: 'w2',
      stage: 'week',
      teamId: 't1',
      members,
      groupScores: { g1: 12, g2: 14 },
      individualScores: { [A]: { criteria: { i1: 13 }, absent: false }, [B]: { criteria: { i1: 10 }, absent: false } },
    }),
    // Mini-jury: individual 15, group 17 → 16.2
    evaluation({
      id: 'j1',
      stage: 'jury',
      teamId: 't1',
      members,
      groupScores: { g1: 17, g2: 17 },
      individualScores: { [A]: { criteria: { i1: 15 }, absent: false }, [B]: { criteria: { i1: 10 }, absent: false } },
    }),
  ];

  it('averages week evaluators, weights 30/70, adds the prize bonus', () => {
    const r = computeStudentResult({ email: A, ...members[A] }, t, evaluations, g);
    expect(r.weekGrades).toEqual([15.2, 13]);
    expect(r.weekAvg).toBe(14.1);
    expect(r.juryGrade).toBe(16.2);
    expect(r.finalBeforeBonus).toBe(15.57);
    expect(r.bonus).toBe(1.5);
    expect(r.final).toBe(17.07);
    expect(r.status).toBe('complete');
    expect(r.issues).toEqual([]);
  });

  it('caps the final grade at 20', () => {
    const perfect = evaluations.map((e) => ({
      ...e,
      groupScores: { g1: 20, g2: 20 },
      individualScores: { [A]: { criteria: { i1: 20 }, absent: false } },
    }));
    const r = computeStudentResult({ email: A, ...members[A] }, t, perfect, g);
    expect(r.finalBeforeBonus).toBe(20);
    expect(r.final).toBe(20);
  });

  it('ignores unlocked evaluations and reports them as pending', () => {
    const withDraft = [
      ...evaluations,
      evaluation({ id: 'w3', stage: 'week', teamId: 't1', locked: false, status: 'in_progress' }),
    ];
    const r = computeStudentResult({ email: A, ...members[A] }, t, withDraft, g);
    expect(r.weekAvg).toBe(14.1);
    expect(r.status).toBe('incomplete');
    expect(r.issues).toContain('pending_evaluations');
  });

  it('leaves out a grid holding a score off the scale (one evaluator cannot outweigh the others)', () => {
    for (const bad of [999, -5, Number.NaN, '18' as unknown as number]) {
      const tampered = [{ ...evaluations[0], groupScores: { g1: bad, g2: null } }, ...evaluations.slice(1)];
      const r = computeStudentResult({ email: A, ...members[A] }, t, tampered, g);
      expect(r.weekGrades).toEqual([13]);
      expect(r.issues).toContain('missing_scores');
    }
    const individual = [
      { ...evaluations[0], individualScores: { [A]: { criteria: { i1: 250 }, absent: false } } },
      ...evaluations.slice(1),
    ];
    expect(computeStudentResult({ email: A, ...members[A] }, t, individual, g).weekGrades).toEqual([13]);
  });

  it('ignores evaluations where the evaluator was absent', () => {
    const extra = evaluation({ id: 'w4', stage: 'week', teamId: 't1', status: 'evaluator_absent' });
    const r = computeStudentResult({ email: A, ...members[A] }, t, [...evaluations, extra], g);
    expect(r.weekAvg).toBe(14.1);
    expect(r.status).toBe('complete');
  });

  it('has no final grade without a validated mini-jury', () => {
    const r = computeStudentResult({ email: A, ...members[A] }, t, evaluations.slice(0, 2), g);
    expect(r.final).toBeNull();
    expect(r.status).toBe('incomplete');
    expect(r.issues).toContain('missing_jury');
  });

  it('missing week evaluations: juryOnly uses the jury grade, zero counts 0 for the week', () => {
    const juryOnly = computeStudentResult({ email: A, ...members[A] }, { ...t, prizeRank: null }, [evaluations[2]], g);
    expect(juryOnly.finalBeforeBonus).toBe(16.2);
    expect(juryOnly.issues).toContain('missing_week');
    const zero = computeStudentResult(
      { email: A, ...members[A] },
      { ...t, prizeRank: null },
      [evaluations[2]],
      grading({ missingWeekPolicy: 'zero' }),
    );
    expect(zero.finalBeforeBonus).toBe(11.34);
  });

  describe('absence policies', () => {
    const absentWeek = evaluation({
      id: 'w1',
      stage: 'week',
      teamId: 't1',
      members,
      groupScores: { g1: 16, g2: null },
      individualScores: { [A]: { criteria: {}, absent: true } },
    });
    const evs = [absentWeek, evaluations[1], evaluations[2]];

    it('exclude: the evaluation is left out for the absent student', () => {
      const r = computeStudentResult({ email: A, ...members[A] }, t, evs, g);
      expect(r.weekGrades).toEqual([13]);
      expect(r.issues).toContain('absent_week');
    });

    it('zeroIndividual: individual 0, group still counts', () => {
      const r = computeStudentResult({ email: A, ...members[A] }, t, evs, grading({ absentPolicy: 'zeroIndividual' }));
      expect(r.weekGrades).toEqual([9.6, 13]);
    });

    it('zeroStage: the stage grade is 0', () => {
      const r = computeStudentResult({ email: A, ...members[A] }, t, evs, grading({ absentPolicy: 'zeroStage' }));
      expect(r.weekGrades).toEqual([0, 13]);
    });

    it('a whole team absent counts as absent for each member', () => {
      const teamAbsent = evaluation({ id: 'w9', stage: 'week', teamId: 't1', status: 'team_absent' });
      const r = computeStudentResult(
        { email: A, ...members[A] },
        t,
        [teamAbsent, evaluations[2]],
        grading({ absentPolicy: 'zeroStage' }),
      );
      expect(r.weekGrades).toEqual([0]);
    });
  });

  it('computeResults covers every member of every team', () => {
    const results = computeResults([t], evaluations, g);
    expect(results.map((r) => r.email).sort()).toEqual([A, B].sort());
    const b = results.find((r) => r.email === B)!;
    // B: week (0.4*10+0.6*16=13.6, 0.4*10+0.6*13=11.8) → 12.7 ; jury 0.4*10+0.6*17=14.2
    expect(b.weekAvg).toBe(12.7);
    expect(b.juryGrade).toBe(14.2);
    expect(b.finalBeforeBonus).toBe(13.75);
    expect(b.final).toBe(15.25);
  });
});

describe('validateEvaluation', () => {
  const g = grading();
  const members = { [A]: member('ING4'), [B]: member('LM3') };

  it('requires every required score and every present member', () => {
    const issues = validateEvaluation(
      {
        status: 'done',
        members,
        groupScores: { g1: 12 },
        individualScores: { [A]: { criteria: { i1: 25 }, absent: false }, [B]: { criteria: {}, absent: true } },
      },
      g,
    );
    expect(issues).toEqual([
      { code: 'missing_group', criterionId: 'g2', email: undefined },
      { code: 'out_of_range', criterionId: 'i1', email: A },
    ]);
  });

  it('accepts not-applicable optional criteria and absent members', () => {
    const issues = validateEvaluation(
      {
        status: 'done',
        members,
        groupScores: { g1: 12, g2: null },
        individualScores: { [A]: { criteria: { i1: 15 }, absent: false }, [B]: { criteria: {}, absent: true } },
      },
      g,
    );
    expect(issues).toEqual([]);
  });

  it('needs no score when the team or the evaluator was absent', () => {
    expect(validateEvaluation({ status: 'team_absent', members, groupScores: {}, individualScores: {} }, g)).toEqual(
      [],
    );
  });
});

describe('rankTeams', () => {
  it('orders teams by validated mini-jury group grade', () => {
    const g = grading();
    const ranking = rankTeams(
      [team('t1', {}), team('t2', {}), team('t3', {})],
      [
        evaluation({ id: '1', stage: 'jury', teamId: 't1', groupScores: { g1: 12, g2: null } }),
        evaluation({ id: '2', stage: 'jury', teamId: 't2', groupScores: { g1: 17, g2: 15 } }),
        evaluation({ id: '3', stage: 'jury', teamId: 't3', groupScores: { g1: 19, g2: 19 }, locked: false }),
      ],
      g,
    );
    expect(ranking.map((r) => r.teamId)).toEqual(['t2', 't1', 't3']);
    expect(ranking[0].juryGroup).toBe(16);
    expect(ranking[2].juryGroup).toBeNull();
  });
});
