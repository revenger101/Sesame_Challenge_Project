import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  increment,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

import {
  COORD,
  EID,
  EVAL,
  EXPERT,
  OUTSIDER,
  S1,
  S2,
  S3,
  S4,
  S5,
  SUP,
  as,
  future,
  memberEntry,
  seed,
  setupEnv,
  teamDoc,
  testEnv,
  uidOf,
} from './setup';

/**
 * Attack tests: what a signed-in person could try with a script instead of the app.
 * Each block starts with what the app itself writes (it must keep working), then the abuses.
 */

beforeAll(setupEnv);
afterAll(() => testEnv().cleanup());
beforeEach(() => seed());

const long = (n: number) => 'x'.repeat(n);

const notice = (by: string, to: string[], kind: string, extra: Record<string, unknown> = {}) => ({
  editionId: EID,
  toEmails: to,
  title: 'Nouveau membre',
  body: 'Texte',
  kind,
  link: '/app/team',
  createdByEmail: by,
  channels: ['push', 'email'],
  createdAt: serverTimestamp(),
  sentAt: null,
  ...extra,
});
const queue = (db: Firestore) => collection(db, 'notificationQueue');

describe('fake official messages (notifications are also e-mailed)', () => {
  it('a student tells only the people of their own team', async () => {
    await assertSucceeds(addDoc(queue(as(S1)), notice(S1, [S2], 'team', { teamId: 't1' })));
    // Someone of another team, an evaluator, the coordination.
    for (const to of [S5, EVAL, COORD])
      await assertFails(addDoc(queue(as(S1)), notice(S1, [to], 'team', { teamId: 't1' })));
    // Another team's id, to reach its members.
    await assertFails(addDoc(queue(as(S1)), notice(S1, [S5], 'team', { teamId: 't2' })));
    // No team at all.
    await assertFails(addDoc(queue(as(S1)), notice(S1, [S2], 'team')));
    await assertFails(addDoc(queue(as(S3)), notice(S3, [S1], 'team', { teamId: 't1' })));
  });

  it('a message to someone outside the team needs an invitation sent in the same batch', async () => {
    const db = as(S1);
    const sendInvite = () => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'editions', EID, 'invitations', `t1__${S3}`), {
        teamId: 't1',
        teamName: 'Team t1',
        toEmail: S3,
        fromEmail: S1,
        fromName: 'S1 Test',
        status: 'pending',
        createdAt: serverTimestamp(),
        respondedAt: null,
      });
      batch.set(doc(queue(db)), notice(S1, [S3], 'team', { teamId: 't1' }));
      return batch.commit();
    };
    await assertSucceeds(sendInvite());
    // The invitation already exists: no more messages to that person through it.
    await assertFails(addDoc(queue(db), notice(S1, [S3], 'team', { teamId: 't1' })));
    // Without any invitation.
    await assertFails(addDoc(queue(db), notice(S1, [S5], 'team', { teamId: 't1' })));
  });

  it('meeting messages go to the meeting’s team and expert only', async () => {
    // S5 booked slot3 with the expert.
    await assertSucceeds(addDoc(queue(as(S5)), notice(S5, [EXPERT], 'booking', { slotId: 'slot3' })));
    await assertSucceeds(addDoc(queue(as(EXPERT)), notice(EXPERT, [S5], 'booking', { slotId: 'slot3' })));
    // Not their meeting.
    await assertFails(addDoc(queue(as(S1)), notice(S1, [EXPERT], 'booking', { slotId: 'slot3' })));
    // Their meeting, used to reach someone else.
    await assertFails(addDoc(queue(as(S5)), notice(S5, [EXPERT, S1], 'booking', { slotId: 'slot3' })));
    await assertFails(addDoc(queue(as(EXPERT)), notice(EXPERT, [S1], 'booking', { slotId: 'slot3' })));
    // A slot without a meeting.
    await assertFails(addDoc(queue(as(S5)), notice(S5, [EXPERT], 'booking', { slotId: 'slot1' })));
  });

  it('the job’s fields cannot be forged', async () => {
    const ok = notice(S1, [S2], 'team', { teamId: 't1' });
    await assertFails(addDoc(queue(as(S1)), { ...ok, channels: ['sms'] }));
    await assertFails(addDoc(queue(as(S1)), { ...ok, channels: 'email' }));
    await assertFails(addDoc(queue(as(S1)), { ...ok, createdAt: new Date(2020, 0, 1) }));
    await assertFails(addDoc(queue(as(S1)), { ...ok, from: 'direction@sesame.com.tn' }));
    await assertFails(addDoc(queue(as(S1)), { ...ok, kind: 'urgent' }));
    await assertFails(addDoc(queue(as(S1)), { ...ok, body: long(1001) }));
    await assertFails(addDoc(queue(as(COORD)), { ...notice(COORD, [S1], 'broadcast'), html: '<a href="x">' }));
  });
});

describe('the audit log cannot be faked or blocked', () => {
  const entry = (by: string, extra: Record<string, unknown> = {}) => ({
    actorEmail: by,
    action: 'booking.cancel',
    path: `editions/${EID}/bookings/slot3`,
    before: null,
    after: null,
    reason: 'Indisponible',
    at: serverTimestamp(),
    ...extra,
  });
  const audit = (db: Firestore) => collection(db, 'editions', EID, 'audit');

  it('students, supervisors and evaluators write nothing to it', async () => {
    for (const who of [S1, SUP, EVAL]) await assertFails(addDoc(audit(as(who)), entry(who)));
  });

  it('nobody but the staff takes the id of a grade correction in advance', async () => {
    // ev1 is EVAL's evaluation: its first correction would be audit/ev1_r1.
    await assertFails(setDoc(doc(as(EVAL), 'editions', EID, 'audit', 'ev1_r1'), entry(EVAL)));
    await assertFails(setDoc(doc(as(EXPERT), 'editions', EID, 'audit', 'ev1_r1'), entry(EXPERT)));
  });

  it('an expert logs their meeting changes only', async () => {
    await assertSucceeds(addDoc(audit(as(EXPERT)), entry(EXPERT)));
    await assertSucceeds(addDoc(audit(as(EXPERT)), entry(EXPERT, { action: 'booking.move' })));
    await assertFails(addDoc(audit(as(EXPERT)), entry(EXPERT, { action: 'evaluation.reopen' })));
    await assertFails(addDoc(audit(as(EXPERT)), entry(EXPERT, { path: `editions/${EID}/evaluations/ev1` })));
    await assertFails(addDoc(audit(as(EXPERT)), entry(EXPERT, { reason: long(1001) })));
    await assertFails(addDoc(audit(as(EXPERT)), entry(EXPERT, { extra: true })));
  });

  it('entries keep their shape for the staff too', async () => {
    await assertSucceeds(addDoc(audit(as(COORD)), entry(COORD, { action: 'team.update' })));
    await assertFails(addDoc(audit(as(COORD)), entry(COORD, { action: long(61) })));
    await assertFails(addDoc(audit(as(COORD)), entry(COORD, { note: 'x' })));
  });
});

describe('grades stay within the scale', () => {
  const ev1 = (db: Firestore) => doc(db, 'editions', EID, 'evaluations', 'ev1');
  const scores = (group: Record<string, unknown>, individual: Record<string, unknown> = {}) => ({
    status: 'in_progress',
    groupScores: group,
    individualScores: individual,
    updatedAt: serverTimestamp(),
  });

  it('the evaluator saves scores from 0 to 20, quarter points and “not applicable”', async () => {
    await assertSucceeds(
      updateDoc(
        ev1(as(EVAL)),
        scores({ c1: 0, c2: 12.25, c3: 20, c4: null }, { [S1]: { criteria: { i1: 14.5, i2: null }, absent: false } }),
      ),
    );
  });

  it('the largest grid allowed stays within the rules’ evaluation budget', async () => {
    // Firestore stops after 1,000 expressions per request: 16 group criteria, 12 students × 16 criteria.
    const group = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`c${i}`, 13.75]));
    const criteria = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`i${i}`, 12.5]));
    const individual = Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`p${i}@x.tn`, { criteria, absent: false }]),
    );
    await assertSucceeds(updateDoc(ev1(as(EVAL)), { ...scores(group, individual), status: 'done', locked: true }));
  });

  it('a group score off the scale is refused, for the evaluator and for the staff', async () => {
    for (const bad of [999, 20.5, -1, '18', true, { v: 1 }])
      await assertFails(updateDoc(ev1(as(EVAL)), scores({ c1: 10, c2: bad })));
    await assertFails(updateDoc(ev1(as(COORD)), scores({ c1: 999 })));
    // Students' scores are too many to check here: the grade calculation leaves out such a grid
    // (src/app/domain/grading.spec.ts › “leaves out a grid holding a score off the scale”).
  });

  it('a score hidden past the 16th criterion or the 12th student is refused', async () => {
    const many = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`c${i}`, 10]));
    await assertFails(updateDoc(ev1(as(EVAL)), scores(many)));
    const students = Object.fromEntries(
      Array.from({ length: 13 }, (_, i) => [`p${i}@x.tn`, { criteria: { i1: 10 }, absent: false }]),
    );
    await assertFails(updateDoc(ev1(as(EVAL)), scores({}, students)));
    await assertFails(updateDoc(ev1(as(EVAL)), scores({}, ['not', 'a', 'map'] as unknown as Record<string, unknown>)));
  });

  it('only the coordination records an absent evaluator', async () => {
    await assertFails(updateDoc(ev1(as(EVAL)), { status: 'evaluator_absent', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ev1(as(EVAL)), { status: 'team_absent', updatedAt: serverTimestamp() }));
  });
});

describe('storage: no oversized or unexpected fields', () => {
  it('profiles: verified owners, known fields, bounded sizes', async () => {
    const mine = (db: Firestore, email: string) => doc(db, 'users', uidOf(email));
    await assertSucceeds(
      setDoc(mine(as(S1), S1), { email: S1, displayName: 'S1 Test', lastLoginAt: serverTimestamp() }),
    );
    await assertSucceeds(updateDoc(mine(as(S1), S1), { inboxSeenAt: serverTimestamp() }));
    // A throwaway account never confirmed.
    await assertFails(setDoc(mine(as(OUTSIDER, false), OUTSIDER), { email: OUTSIDER }));
    await assertFails(setDoc(mine(as(S3), S3), { email: S3, blob: long(5000) }));
    await assertFails(setDoc(mine(as(S3), S3), { email: S3, displayName: long(201) }));
    await assertFails(updateDoc(mine(as(S1), S1), { roles: ['coordinator'] }));
  });

  it('devices: known fields, bounded sizes', async () => {
    const device = (token: string, extra: Record<string, unknown> = {}) =>
      setDoc(doc(as(S1), 'users', uidOf(S1), 'devices', token), {
        token,
        platform: 'android',
        email: S1,
        editionId: EID,
        updatedAt: serverTimestamp(),
        ...extra,
      });
    await assertSucceeds(device('tok'));
    await assertFails(device('tok2', { payload: long(10_000) }));
    await assertFails(device('tok3', { platform: long(21) }));
    await assertFails(device(long(1025)));
  });

  it('team sheet: bounded texts and a web address only', async () => {
    const sheet = (s: Record<string, unknown>) =>
      updateDoc(doc(as(S1), 'editions', EID, 'teams', 't1'), {
        sheet: { title: 'Projet', need: '', solution: '', moodleUrl: '', updatedByEmail: S1, ...s },
        updatedAt: serverTimestamp(),
      });
    await assertSucceeds(sheet({ need: long(2000), moodleUrl: 'https://moodle.sesame.com.tn/x' }));
    await assertFails(sheet({ need: long(2001) }));
    await assertFails(sheet({ title: long(121) }));
    await assertFails(sheet({ moodleUrl: 'javascript:alert(1)' }));
    await assertFails(sheet({ moodleUrl: 'https://x' + long(500) }));
    await assertFails(sheet({ attachment: long(100) }));
    await assertFails(sheet({ updatedByEmail: S2 }));
  });

  it('a team created by a student: no extra field, no borrowed name', async () => {
    const create = (extra: Record<string, unknown>, member = memberEntry(S3, 'ING4')) => {
      const db = as(S3);
      const batch = writeBatch(db);
      batch.set(doc(db, 'editions', EID, 'teams', 'n1'), {
        ...teamDoc('n1', { [S3]: { program: 'ING4' } }),
        members: { [S3]: member },
        ...extra,
      });
      batch.update(doc(db, 'editions', EID, 'roster', S3), { teamId: 'n1', updatedAt: serverTimestamp() });
      return batch.commit();
    };
    await assertFails(create({ bonus: 2 }));
    await assertFails(create({ sheet: { title: '', need: long(3000), solution: '', moodleUrl: '' } }));
    await assertFails(create({}, { ...memberEntry(S3, 'ING4'), firstName: 'Directeur' }));
    await assertFails(create({}, { ...memberEntry(S3, 'ING4'), role: 'chef' }));
    await assertSucceeds(create({}));
  });

  it('invitations: known fields; cancelling changes nothing else', async () => {
    const inv = doc(as(S1), 'editions', EID, 'invitations', `t1__${S3}`);
    const base = {
      teamId: 't1',
      teamName: 'Team t1',
      toEmail: S3,
      fromEmail: S1,
      fromName: 'S1 Test',
      status: 'pending',
      createdAt: serverTimestamp(),
      respondedAt: null,
    };
    await assertFails(setDoc(inv, { ...base, message: long(500) }));
    await assertFails(setDoc(inv, { ...base, fromName: long(121) }));
    await assertSucceeds(setDoc(inv, base));
    await assertFails(updateDoc(inv, { status: 'cancelled', fromName: 'La direction' }));
    await assertSucceeds(updateDoc(inv, { status: 'cancelled', respondedAt: serverTimestamp() }));
  });

  it('expert slots: real time ranges and bounded texts', async () => {
    const slot = (extra: Record<string, unknown>) =>
      setDoc(doc(as(EXPERT), 'editions', EID, 'slots', 'n1'), {
        expertEmail: EXPERT,
        expertName: 'Expert',
        start: future(3),
        end: future(3.04),
        location: 'B12',
        booked: false,
        ...extra,
      });
    await assertFails(slot({ end: future(5) }));
    await assertFails(slot({ end: future(2) }));
    await assertFails(slot({ start: 'demain' }));
    await assertFails(slot({ location: long(121) }));
    await assertFails(slot({ note: 'x' }));
    await assertSucceeds(slot({}));
  });

  it('advice: known fields, bounded sizes', async () => {
    const advice = (extra: Record<string, unknown>) =>
      addDoc(collection(as(EVAL), 'editions', EID, 'teams', 't1', 'advice'), {
        text: 'Conseil',
        evaluatorEmail: EVAL,
        evaluatorName: 'Eval Test',
        evaluationId: 'ev1',
        stage: 'week',
        at: serverTimestamp(),
        ...extra,
      });
    await assertSucceeds(advice({}));
    await assertFails(advice({ text: long(4001) }));
    await assertFails(advice({ grade: 20 }));
    await assertFails(advice({ at: new Date(2020, 0, 1) }));
  });
});

describe('meetings', () => {
  it('a booking lists exactly the team’s members (the expert notifies them)', async () => {
    // The booking copies the slot's times, as the app does.
    const slot = (await getDoc(doc(as(S1), 'editions', EID, 'slots', 'slot1'))).data()!;
    const withTimes = (emails: string[]) => {
      const db = as(S1);
      const batch = writeBatch(db);
      batch.set(doc(db, 'editions', EID, 'bookings', 'slot1'), {
        slotId: 'slot1',
        teamId: 't1',
        teamName: 'Team t1',
        teamEmails: emails,
        bookedByEmail: S1,
        expertEmail: EXPERT,
        start: slot['start'],
        end: slot['end'],
        location: 'B12',
        topic: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'editions', EID, 'slots', 'slot1'), { booked: true, updatedAt: serverTimestamp() });
      return batch.commit();
    };
    await assertFails(withTimes([S1, S2, S5]));
    await assertFails(withTimes([S1]));
    await assertSucceeds(withTimes([S1, S2]));
  });

  it('someone without a team sees no meeting that has no team', async () => {
    await testEnv().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'editions', EID, 'bookings', 'slot2'), {
        slotId: 'slot2',
        teamId: null,
        expertEmail: EXPERT,
        bookedByEmail: COORD,
        topic: 'Réservé par la coordination',
      });
    });
    await assertFails(getDoc(doc(as(S3), 'editions', EID, 'bookings', 'slot2')));
    await assertFails(updateDoc(doc(as(S3), 'editions', EID, 'bookings', 'slot2'), { topic: 'x' }));
    await assertSucceeds(getDoc(doc(as(EXPERT), 'editions', EID, 'bookings', 'slot2')));
  });
});

describe('people outside the Challenge', () => {
  it('see neither the edition nor the settings', async () => {
    await assertFails(getDoc(doc(as(OUTSIDER), 'editions', EID)));
    await assertFails(getDoc(doc(as(OUTSIDER, false), 'config', 'app')));
    await assertSucceeds(getDoc(doc(as(OUTSIDER), 'config', 'app')));
    await assertSucceeds(getDoc(doc(as(S1), 'editions', EID)));
  });
});

describe('the app’s own batches still pass (same writes as src/app/core/data)', () => {
  it('accepting an invitation tells the team', async () => {
    await setDoc(doc(as(S2), 'editions', EID, 'invitations', `t1__${S4}`), {
      teamId: 't1',
      teamName: 'Team t1',
      toEmail: S4,
      fromEmail: S2,
      fromName: 'S2 Test',
      status: 'pending',
      createdAt: serverTimestamp(),
      respondedAt: null,
    });
    const db = as(S4);
    const batch = writeBatch(db);
    batch.update(doc(db, 'editions', EID, 'invitations', `t1__${S4}`), {
      status: 'accepted',
      respondedAt: serverTimestamp(),
    });
    batch.update(
      doc(db, 'editions', EID, 'teams', 't1'),
      'memberEmails',
      arrayUnion(S4),
      new FieldPath('members', S4),
      memberEntry(S4, 'LM3'),
      new FieldPath('programCounts', 'LM3'),
      increment(1),
      'updatedAt',
      serverTimestamp(),
    );
    batch.update(doc(db, 'editions', EID, 'roster', S4), { teamId: 't1', updatedAt: serverTimestamp() });
    batch.set(doc(queue(db)), notice(S4, [S1, S2], 'team', { teamId: 't1' }));
    await assertSucceeds(batch.commit());
  });

  it('leaving a team tells the others', async () => {
    const db = as(S2);
    const batch = writeBatch(db);
    batch.update(
      doc(db, 'editions', EID, 'teams', 't1'),
      'memberEmails',
      arrayRemove(S2),
      new FieldPath('members', S2),
      deleteField(),
      new FieldPath('programCounts', 'LM3'),
      deleteField(),
      'updatedAt',
      serverTimestamp(),
    );
    batch.update(doc(db, 'editions', EID, 'roster', S2), { teamId: null, updatedAt: serverTimestamp() });
    batch.set(doc(queue(db)), notice(S2, [S1], 'team', { teamId: 't1' }));
    await assertSucceeds(batch.commit());
  });

  it('the expert cancels a meeting: log entry and message in the same batch', async () => {
    const db = as(EXPERT);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'editions', EID, 'bookings', 'slot3'));
    batch.update(doc(db, 'editions', EID, 'slots', 'slot3'), { booked: false, updatedAt: serverTimestamp() });
    batch.set(doc(collection(db, 'editions', EID, 'audit')), {
      actorEmail: EXPERT,
      action: 'booking.cancel',
      path: `editions/${EID}/bookings/slot3`,
      before: { teamId: 't2' },
      after: null,
      reason: 'Indisponible',
      at: serverTimestamp(),
    });
    batch.set(doc(queue(db)), notice(EXPERT, [S5], 'booking', { slotId: 'slot3' }));
    await assertSucceeds(batch.commit());
  });

  it('the expert moves a meeting, then logs it and tells the team', async () => {
    const db = as(EXPERT);
    const booking = (await getDoc(doc(db, 'editions', EID, 'bookings', 'slot3'))).data()!;
    await assertSucceeds(
      runTransaction(db, async (tx) => {
        const to = (await tx.get(doc(db, 'editions', EID, 'slots', 'slot1'))).data()!;
        tx.delete(doc(db, 'editions', EID, 'bookings', 'slot3'));
        tx.update(doc(db, 'editions', EID, 'slots', 'slot3'), { booked: false, updatedAt: serverTimestamp() });
        tx.set(doc(db, 'editions', EID, 'bookings', 'slot1'), {
          ...booking,
          slotId: 'slot1',
          start: to['start'],
          end: to['end'],
          location: to['location'],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(doc(db, 'editions', EID, 'slots', 'slot1'), { booked: true, updatedAt: serverTimestamp() });
      }),
    );
    const batch = writeBatch(db);
    batch.set(doc(collection(db, 'editions', EID, 'audit')), {
      actorEmail: EXPERT,
      action: 'booking.move',
      path: `editions/${EID}/bookings/slot1`,
      before: { slotId: 'slot3' },
      after: { slotId: 'slot1' },
      reason: null,
      at: serverTimestamp(),
    });
    batch.set(doc(queue(db)), notice(EXPERT, [S5], 'booking', { slotId: 'slot1' }));
    await assertSucceeds(batch.commit());
  });
});
