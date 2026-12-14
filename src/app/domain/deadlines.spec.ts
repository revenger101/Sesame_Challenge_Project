import { deadlineNotices } from './deadlines';
import { edition, member, person, team } from './testing/fixtures';

const deadline = new Date(2027, 1, 10, 18);
const sheetDeadline = new Date(2027, 1, 20, 18);
const base = edition();
const open = edition({
  phase: 'registration',
  dates: { ...base.dates, registrationDeadline: deadline, sheetDeadline },
});

const full = team(
  't1',
  {
    'a1@x.tn': member('ING4'),
    'a2@x.tn': member('ING4'),
    'a3@x.tn': member('ING4'),
    'a4@x.tn': member('ING4'),
    'a5@x.tn': member('LM3'),
  },
  { sheet: { title: 'T', need: 'N', solution: 'S', moodleUrl: 'https://moodle' } },
);
const small = team(
  't2',
  { 'b1@x.tn': member('ING4') },
  { sheet: { title: 'T', need: '', solution: '', moodleUrl: '' } },
);
const roster = [
  person('a1@x.tn', { teamId: 't1' }),
  person('b1@x.tn', { teamId: 't2' }),
  person('alone@x.tn', { teamId: null }),
  person('inactive@x.tn', { teamId: null, active: false }),
  person('coord@x.tn', { teamId: null, roles: ['coordinator'] }),
];

describe('deadlineNotices', () => {
  it('tells each person only what they still have to do', () => {
    const notices = deadlineNotices(open, roster, [full, small]);
    expect(notices.map((n) => [n.key, n.recipients, n.at])).toEqual([
      ['deadline_noTeam', ['alone@x.tn'], deadline],
      ['deadline_incompleteTeam', ['b1@x.tn'], deadline],
      ['deadline_sheet', ['b1@x.tn'], sheetDeadline],
    ]);
  });

  it('stays silent once registration is over, on a closed or archived edition, or without dates', () => {
    const keys = (e: typeof open) => deadlineNotices(e, roster, [full, small]).map((n) => n.key);
    expect(keys({ ...open, phase: 'challenge' })).toEqual(['deadline_sheet']);
    expect(keys({ ...open, phase: 'closed' })).toEqual([]);
    expect(keys({ ...open, archived: true })).toEqual([]);
    expect(keys({ ...open, dates: { ...open.dates, registrationDeadline: null, sheetDeadline: null } })).toEqual([]);
  });

  it('says nothing when everybody is ready', () => {
    expect(deadlineNotices(open, [roster[0]], [full])).toEqual([]);
  });
});
