import { describe, expect, it } from 'vitest';

import { expectedStudents, workshopRecipients, workshopVisibleTo } from './audience';
import type { Audience } from './models';
import { person } from './testing/fixtures';

const roster = [
  person('ing@x.tn', { program: 'ING4', teamId: 't1' }),
  person('lm@x.tn', { program: 'LM3', teamId: 't2' }),
  person('off@x.tn', { program: 'ING4', active: false }),
  person('coord@x.tn', { program: null, roles: ['coordinator'] }),
  person('sup@x.tn', { program: null, roles: ['supervisor'] }),
  person('jury@x.tn', { program: null, roles: ['evaluator'] }),
];
const audience = (a: Partial<Audience>): Audience => ({ type: 'all', programs: [], teamIds: [], ...a });
const emails = (list: readonly { email: string }[]) => list.map((p) => p.email).sort();

describe('expectedStudents', () => {
  it('keeps active students of the audience', () => {
    expect(emails(expectedStudents(audience({ type: 'all' }), roster))).toEqual(['ing@x.tn', 'lm@x.tn']);
    expect(emails(expectedStudents(audience({ type: 'programs', programs: ['LM3'] }), roster))).toEqual(['lm@x.tn']);
    expect(emails(expectedStudents(audience({ type: 'teams', teamIds: ['t1'] }), roster))).toEqual(['ing@x.tn']);
    expect(expectedStudents(audience({ type: 'staff' }), roster)).toEqual([]);
  });
});

describe('workshopRecipients', () => {
  it('notifies everyone for an "all" workshop', () => {
    expect(workshopRecipients(audience({ type: 'all' }), roster).sort()).toEqual([
      'coord@x.tn',
      'ing@x.tn',
      'jury@x.tn',
      'lm@x.tn',
      'sup@x.tn',
    ]);
  });

  it('targets students, coordinators and the supervisors of chosen teams', () => {
    const teams = [
      { id: 't1', supervisorEmail: 'sup@x.tn' },
      { id: 't2', supervisorEmail: null },
    ];
    expect(workshopRecipients(audience({ type: 'teams', teamIds: ['t1'] }), roster, teams).sort()).toEqual([
      'coord@x.tn',
      'ing@x.tn',
      'sup@x.tn',
    ]);
    expect(workshopRecipients(audience({ type: 'programs', programs: ['LM3'] }), roster, teams).sort()).toEqual([
      'coord@x.tn',
      'lm@x.tn',
    ]);
  });

  it('only staff for a staff meeting', () => {
    expect(workshopRecipients(audience({ type: 'staff' }), roster).sort()).toEqual([
      'coord@x.tn',
      'jury@x.tn',
      'sup@x.tn',
    ]);
  });
});

describe('workshopVisibleTo', () => {
  it('shows team workshops to the supervisor of a targeted team', () => {
    const w = { audience: audience({ type: 'teams', teamIds: ['t1'] }) };
    expect(
      workshopVisibleTo(w, {
        email: 'sup@x.tn',
        roles: ['supervisor'],
        program: null,
        teamId: null,
        supervisedTeamIds: ['t1'],
      }),
    ).toBe(true);
    expect(
      workshopVisibleTo(w, {
        email: 'sup@x.tn',
        roles: ['supervisor'],
        program: null,
        teamId: null,
        supervisedTeamIds: ['t9'],
      }),
    ).toBe(false);
    expect(workshopVisibleTo(w, { email: 'lm@x.tn', roles: ['student'], program: 'LM3', teamId: 't2' })).toBe(false);
  });
});
