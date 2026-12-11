import { canJoin, checkComposition, remainingCapacity } from './composition';
import { edition } from './testing/fixtures';

const rules = edition().teamRules; // mixed 5..6, ING4 4..4, LM3 1..2, ISIPA isolated 1..6
const p = (...programs: (string | null)[]) => programs.map((program) => ({ program }));

describe('checkComposition', () => {
  it('accepts 4 ING4 + 1 LM3 and 4 ING4 + 2 LM3', () => {
    expect(checkComposition(p('ING4', 'ING4', 'ING4', 'ING4', 'LM3'), rules).compliant).toBe(true);
    expect(checkComposition(p('ING4', 'ING4', 'ING4', 'ING4', 'LM3', 'LM3'), rules).compliant).toBe(true);
  });

  it('reports a forming team as incomplete only', () => {
    const r = checkComposition(p('ING4', 'ING4', 'LM3'), rules);
    expect(r.compliant).toBe(false);
    expect(r.incompleteOnly).toBe(true);
    expect(r.issues.map((i) => i.code)).toEqual(['too_small', 'program_below_min']);
  });

  it('reports maximums and unknown programs', () => {
    const r = checkComposition(p('ING4', 'ING4', 'ING4', 'ING4', 'ING4', 'LM3', null), rules);
    expect(r.incompleteOnly).toBe(false);
    expect(r.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['program_unknown', 'too_large', 'program_above_max']),
    );
  });

  it('keeps isolated programs in their own teams', () => {
    expect(checkComposition(p('ISIPA', 'ISIPA', 'ISIPA'), rules).compliant).toBe(true);
    const mixed = checkComposition(p('ISIPA', 'ING4'), rules);
    expect(mixed.issues.map((i) => i.code)).toContain('mixed_isolated');
  });
});

describe('canJoin', () => {
  it('allows joining while below maximums', () => {
    expect(canJoin(p('ING4', 'ING4'), 'ING4', rules)).toEqual({ ok: true });
    expect(canJoin(p('ING4', 'ING4', 'ING4', 'ING4', 'LM3'), 'LM3', rules)).toEqual({ ok: true });
  });

  it('refuses a fifth ING4 or a third LM3', () => {
    const fifth = canJoin(p('ING4', 'ING4', 'ING4', 'ING4'), 'ING4', rules);
    expect(fifth.ok).toBe(false);
    const third = canJoin(p('ING4', 'LM3', 'LM3'), 'LM3', rules);
    expect(third.ok || third.issue.code).toBe('program_above_max');
  });

  it('refuses mixing an isolated program, both ways', () => {
    expect(canJoin(p('ING4'), 'ISIPA', rules).ok).toBe(false);
    expect(canJoin(p('ISIPA'), 'ING4', rules).ok).toBe(false);
    expect(canJoin(p('ISIPA'), 'ISIPA', rules).ok).toBe(true);
    expect(canJoin([], 'ISIPA', rules).ok).toBe(true);
  });

  it('refuses unknown or unlisted programs', () => {
    expect(canJoin([], null, rules).ok).toBe(false);
    expect(canJoin([], 'MBA', rules).ok).toBe(false);
  });
});

describe('remainingCapacity', () => {
  it('is bounded by the program maximum and the team size', () => {
    expect(remainingCapacity(p('ING4', 'ING4', 'ING4', 'ING4', 'LM3'), rules)).toEqual({ ING4: 0, LM3: 1 });
  });
});
