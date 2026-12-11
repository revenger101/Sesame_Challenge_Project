import { describe, expect, it } from 'vitest';

import { settingsImpact, slugId, type ImpactContext } from './settings-impact';
import { edition, evaluation, member, person, team } from './testing/fixtures';

const empty: ImpactContext = { roster: [], teams: [], evaluations: [], results: [] };

describe('slugId', () => {
  it('derives a unique id from a label', () => {
    expect(slugId('Qualité du pitch', [])).toBe('qualitedupitch');
    expect(slugId('Qualité du pitch', ['qualitedupitch'])).toBe('qualitedupitch2');
    expect(slugId('???', [], 'critere')).toBe('critere');
  });
});

describe('settingsImpact', () => {
  it('reports nothing when nothing changes', () => {
    const e = edition();
    expect(settingsImpact(e, structuredClone(e), empty)).toEqual([]);
  });

  it('flags a removed program still used by people', () => {
    const e = edition();
    const after = { ...structuredClone(e), programs: e.programs.filter((p) => p.id !== 'LM3') };
    const impact = settingsImpact(e, after, { ...empty, roster: [person('a@x.tn', { program: 'LM3' })] });
    expect(impact).toEqual([expect.objectContaining({ level: 'danger', message: expect.stringContaining('LM3') })]);
  });

  it('compares team compliance under the old and new rules', () => {
    const e = edition();
    const compliant = team('t1', {
      'a@x.tn': member('ING4'),
      'b@x.tn': member('ING4'),
      'c@x.tn': member('ING4'),
      'd@x.tn': member('ING4'),
      'e@x.tn': member('LM3'),
    });
    const after = structuredClone(e);
    after.teamRules.minSize = 6;
    const impact = settingsImpact(e, after, { ...empty, teams: [compliant] });
    expect(impact).toContainEqual({ level: 'warning', message: expect.stringContaining('0/1 équipe(s) conformes') });
  });

  it('flags a removed criterion that already has scores', () => {
    const e = edition();
    const after = structuredClone(e);
    after.grading.groupCriteria = after.grading.groupCriteria.filter((c) => c.id !== 'need');
    const ev = evaluation({ id: 'ev1', stage: 'jury', teamId: 't1', groupScores: { need: 15 } });
    const impact = settingsImpact(e, after, { ...empty, evaluations: [ev] });
    expect(impact.map((i) => i.level)).toContain('danger');
    expect(impact.some((i) => i.message.includes('validées'))).toBe(true);
  });

  it('reminds to republish results after a grading change', () => {
    const e = edition();
    const after = structuredClone(e);
    after.grading.weights = { ...after.grading.weights, week: 0.4, jury: 0.6 };
    const published = [{ email: 'a@x.tn' }] as unknown as ImpactContext['results'];
    expect(
      settingsImpact(e, after, { ...empty, results: published }).some((i) => i.message.includes('republiez')),
    ).toBe(true);
  });

  it('flags prizes and deposit statuses that disappear while in use', () => {
    const e = edition();
    const after = structuredClone(e);
    after.grading.prizes = after.grading.prizes.filter((p) => p.rank !== 3);
    after.depositStatuses = after.depositStatuses.filter((s) => s.id !== 'to_check');
    const t = team('t1', { 'a@x.tn': member('ING4') }, { prizeRank: 3, depositStatus: 'to_check' });
    const messages = settingsImpact(e, after, { ...empty, teams: [t] }).map((i) => i.message);
    expect(messages.some((m) => m.includes('rang 3'))).toBe(true);
    expect(messages.some((m) => m.includes('À vérifier'))).toBe(true);
  });
});
