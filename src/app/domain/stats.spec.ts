import { isRegistrationOpen, isSheetEditable, validateEditionSettings } from './edition-defaults';
import { histogram, mean, median, roundTo } from './stats';
import { edition } from './testing/fixtures';

describe('roundTo', () => {
  it('rounds half up despite binary noise', () => {
    expect(roundTo(15.565, 2)).toBe(15.57);
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(0.1 + 0.2, 2)).toBe(0.3);
    expect(roundTo(17.0700000001, 2)).toBe(17.07);
    expect(roundTo(12.344, 2)).toBe(12.34);
    expect(roundTo(0, 2)).toBe(0);
  });
});

describe('mean / median / histogram', () => {
  it('handles empty input', () => {
    expect(mean([])).toBeNull();
    expect(median([])).toBeNull();
  });

  it('computes values', () => {
    expect(mean([10, 12, 17])).toBe(13);
    expect(median([17, 10, 12, 11])).toBe(11.5);
    expect(histogram([0, 4, 10, 19.5, 20], [0, 10, 20]).map((b) => b.count)).toEqual([2, 3]);
  });
});

describe('edition settings', () => {
  it('accepts the defaults', () => {
    const { id, ...settings } = edition();
    void id;
    expect(validateEditionSettings(settings)).toEqual([]);
  });

  it('rejects inconsistent weights, sizes and dates', () => {
    const e = edition();
    const issues = validateEditionSettings({
      ...e,
      dates: { ...e.dates, registrationOpensAt: new Date(2027, 2, 10), registrationDeadline: new Date(2027, 2, 1) },
      teamRules: { ...e.teamRules, minSize: 7, maxSize: 6 },
      grading: { ...e.grading, weights: { week: 0.5, jury: 0.7, individual: 0.4, group: 0.6 } },
    });
    expect(issues.map((i) => i.path)).toEqual(
      expect.arrayContaining(['dates.registrationDeadline', 'teamRules.minSize', 'grading.weights']),
    );
  });

  it('registration window combines phase and dates', () => {
    const base = edition({ phase: 'registration' });
    const e = {
      ...base,
      dates: { ...base.dates, registrationOpensAt: new Date(2027, 2, 1), registrationDeadline: new Date(2027, 2, 15) },
    };
    expect(isRegistrationOpen(e, new Date(2027, 2, 10))).toBe(true);
    expect(isRegistrationOpen(e, new Date(2027, 2, 16))).toBe(false);
    expect(isRegistrationOpen({ ...e, phase: 'teamsLocked' }, new Date(2027, 2, 10))).toBe(false);
    expect(isRegistrationOpen({ ...e, archived: true }, new Date(2027, 2, 10))).toBe(false);
    expect(
      isSheetEditable(
        { ...e, phase: 'challenge', dates: { ...e.dates, sheetDeadline: new Date(2027, 3, 1) } },
        new Date(2027, 2, 20),
      ),
    ).toBe(true);
  });
});
