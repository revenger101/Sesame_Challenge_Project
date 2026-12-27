import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

import {
  ADMIN,
  COORD,
  EID,
  EVAL,
  EVAL2,
  OUTSIDER,
  S1,
  S2,
  S5,
  SUP,
  anonymous,
  as,
  seed,
  setupEnv,
  testEnv,
} from './setup';

beforeAll(setupEnv);
afterAll(() => testEnv().cleanup());
beforeEach(() => seed());

describe('rule 6: no grade leaks', () => {
  it('students never read evaluations, notes, results or the audit', async () => {
    await assertFails(getDoc(doc(as(S1), 'editions', EID, 'evaluations', 'ev1')));
    await assertFails(getDocs(collection(as(S1), 'editions', EID, 'evaluations')));
    await assertFails(getDoc(doc(as(S1), 'editions', EID, 'evaluations', 'ev1', 'private', 'notes')));
    await assertFails(getDoc(doc(as(S1), 'editions', EID, 'results', S1)));
    await assertFails(getDocs(collection(as(S1), 'editions', EID, 'audit')));
    await assertFails(getDoc(doc(as(SUP), 'editions', EID, 'results', S1)));
  });

  it('an evaluator reads only their own evaluations', async () => {
    await assertSucceeds(getDoc(doc(as(EVAL), 'editions', EID, 'evaluations', 'ev1')));
    await assertFails(getDoc(doc(as(EVAL), 'editions', EID, 'evaluations', 'ev2')));
    await assertSucceeds(
      getDocs(query(collection(as(EVAL), 'editions', EID, 'evaluations'), where('evaluatorEmail', '==', EVAL))),
    );
    await assertFails(getDocs(collection(as(EVAL), 'editions', EID, 'evaluations')));
    await assertSucceeds(getDoc(doc(as(EVAL), 'editions', EID, 'evaluations', 'ev1', 'private', 'notes')));
    await assertFails(getDoc(doc(as(EVAL2), 'editions', EID, 'evaluations', 'ev1', 'private', 'notes')));
  });

  it('staff read everything', async () => {
    await assertSucceeds(getDocs(collection(as(COORD), 'editions', EID, 'evaluations')));
    await assertSucceeds(getDocs(collection(as(ADMIN), 'editions', EID, 'results')));
    await assertSucceeds(getDocs(collection(as(COORD), 'editions', EID, 'audit')));
  });
});

describe('rule 7: locked means locked', () => {
  it('the evaluator scores and validates, then can no longer change anything', async () => {
    const ref = doc(as(EVAL), 'editions', EID, 'evaluations', 'ev1');
    await assertSucceeds(
      updateDoc(ref, { status: 'in_progress', groupScores: { need: 14 }, updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(ref, { teamId: 't2' }));
    await assertFails(updateDoc(ref, { revision: 5 }));
    await assertSucceeds(updateDoc(ref, { status: 'done', locked: true, validatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { groupScores: { need: 20 } }));
    await assertFails(updateDoc(ref, { locked: false }));
    await assertFails(setDoc(doc(as(EVAL), 'editions', EID, 'evaluations', 'ev2', 'private', 'notes'), { text: 'x' }));
  });

  it('another evaluator cannot write', async () => {
    await assertFails(updateDoc(doc(as(EVAL2), 'editions', EID, 'evaluations', 'ev1'), { status: 'done' }));
  });

  it('staff reopen a locked evaluation only with an audit entry for the next revision', async () => {
    const db = as(COORD);
    await assertFails(updateDoc(doc(db, 'editions', EID, 'evaluations', 'ev2'), { locked: false }));
    await assertFails(updateDoc(doc(db, 'editions', EID, 'evaluations', 'ev2'), { locked: false, revision: 1 }));

    const batch = writeBatch(db);
    batch.update(doc(db, 'editions', EID, 'evaluations', 'ev2'), { locked: false, status: 'in_progress', revision: 1 });
    batch.set(doc(db, 'editions', EID, 'audit', 'ev2_r1'), {
      actorEmail: COORD,
      action: 'evaluation.reopen',
      path: 'evaluations/ev2',
      before: { locked: true },
      after: { locked: false },
      reason: 'Erreur de saisie',
      at: serverTimestamp(),
    });
    await assertSucceeds(batch.commit());
  });

  it('the audit entry must be written by the same person', async () => {
    const db = as(COORD);
    const batch = writeBatch(db);
    batch.update(doc(db, 'editions', EID, 'evaluations', 'ev2'), { locked: false, revision: 1 });
    batch.set(doc(db, 'editions', EID, 'audit', 'ev2_r1'), {
      actorEmail: ADMIN,
      action: 'x',
      path: 'evaluations/ev2',
      at: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });

  it('staff assign evaluations; evaluators cannot', async () => {
    const ev = { stage: 'jury', teamId: 't1', evaluatorEmail: EVAL, status: 'todo', locked: false, revision: 0 };
    await assertSucceeds(setDoc(doc(as(COORD), 'editions', EID, 'evaluations', 'ev9'), ev));
    await assertFails(setDoc(doc(as(EVAL), 'editions', EID, 'evaluations', 'ev10'), ev));
  });
});

describe('results', () => {
  it('only staff write results', async () => {
    await assertSucceeds(setDoc(doc(as(COORD), 'editions', EID, 'results', S5), { email: S5, final: 12 }));
    await assertFails(setDoc(doc(as(EVAL), 'editions', EID, 'results', S5), { email: S5, final: 20 }));
    await assertFails(setDoc(doc(as(S1), 'editions', EID, 'results', S1), { email: S1, final: 20 }));
  });
});

describe('rule 8: audit is append-only', () => {
  it('create with own email and server time; never update or delete', async () => {
    await assertSucceeds(
      addDoc(collection(as(COORD), 'editions', EID, 'audit'), {
        actorEmail: COORD,
        action: 'x',
        path: `editions/${EID}/teams/t1`,
        at: serverTimestamp(),
      }),
    );
    await assertFails(
      addDoc(collection(as(COORD), 'editions', EID, 'audit'), {
        actorEmail: ADMIN,
        action: 'x',
        path: `editions/${EID}/teams/t1`,
        at: serverTimestamp(),
      }),
    );
    await assertFails(
      addDoc(collection(as(COORD), 'editions', EID, 'audit'), {
        actorEmail: COORD,
        action: 'x',
        path: `editions/${EID}/teams/t1`,
        at: new Date(2020, 0, 1),
      }),
    );
    await assertFails(updateDoc(doc(as(ADMIN), 'editions', EID, 'audit', 'a1'), { action: 'y' }));
    await assertFails(deleteDoc(doc(as(ADMIN), 'editions', EID, 'audit', 'a1')));
  });
});

describe('notification queue', () => {
  const item = (by: string, to: string[], kind = 'workshop') => ({
    editionId: EID,
    toEmails: to,
    title: 'Atelier modifié',
    body: 'Nouvelle salle',
    kind,
    link: null as string | null,
    createdByEmail: by,
    channels: ['push'],
    createdAt: serverTimestamp(),
    sentAt: null,
  });

  it('edition members queue notifications in their own name', async () => {
    await assertSucceeds(addDoc(collection(as(COORD), 'notificationQueue'), item(COORD, [S1])));
    // S5 booked slot3: they tell the expert about their meeting.
    await assertSucceeds(
      addDoc(collection(as(S5), 'notificationQueue'), { ...item(S5, ['expert@tsp.fr'], 'booking'), slotId: 'slot3' }),
    );
    await assertFails(addDoc(collection(as(S1), 'notificationQueue'), item(COORD, [S5], 'team')));
    await assertFails(addDoc(collection(as(OUTSIDER), 'notificationQueue'), item(OUTSIDER, [S1], 'team')));
    await assertFails(
      addDoc(collection(as(S1), 'notificationQueue'), { ...item(S1, [S5], 'team'), sentAt: new Date() }),
    );
  });

  it('only the staff writes to everybody, and links stay inside the app', async () => {
    const queue = (who: string) => collection(as(who), 'notificationQueue');
    for (const kind of ['broadcast', 'workshop', 'evaluation'])
      await assertFails(addDoc(queue(S1), item(S1, [S5], kind)));
    await assertSucceeds(addDoc(queue(ADMIN), item(ADMIN, [S1], 'broadcast')));
    const many = Array.from({ length: 31 }, (_, i) => `p${i}@sesame.com.tn`);
    await assertFails(addDoc(queue(S1), item(S1, many, 'team')));
    await assertSucceeds(addDoc(queue(COORD), item(COORD, many, 'broadcast')));
    await assertSucceeds(addDoc(queue(S1), { ...item(S1, [S2], 'team'), teamId: 't1', link: '/app/team' }));
    // Invitation of the people just imported.
    await assertSucceeds(addDoc(queue(COORD), { ...item(COORD, [S1], 'broadcast'), link: '/auth/register' }));
    for (const link of ['@evil.example', 'https://evil.example', '/application', '/'])
      await assertFails(addDoc(queue(COORD), { ...item(COORD, [S1]), link }));
  });

  it('recipients read their own notifications only', async () => {
    await addDoc(collection(as(COORD), 'notificationQueue'), item(COORD, [S1]));
    await assertSucceeds(
      getDocs(query(collection(as(S1), 'notificationQueue'), where('toEmails', 'array-contains', S1))),
    );
    await assertFails(getDocs(collection(as(S5), 'notificationQueue')));
  });
});

describe('error reports', () => {
  const report = (by: string, over: Record<string, unknown> = {}) => ({
    editionId: EID,
    actorEmail: by,
    message: 'Boom',
    stack: 'Error: Boom',
    code: null,
    page: '/app/home',
    version: 'abc1234',
    platform: 'web',
    userAgent: 'test',
    createdAt: serverTimestamp(),
    ...over,
  });
  const send = (who: string, over: Record<string, unknown> = {}) =>
    addDoc(collection(as(who), 'errorReports'), report(who, over));

  it('people of the edition report in their own name', async () => {
    await assertSucceeds(send(S1));
    await assertSucceeds(send(S1, { code: 'permission-denied' }));
    await assertSucceeds(send(ADMIN));
    await assertFails(send(S1, { actorEmail: S2 }));
    await assertFails(send(OUTSIDER));
    await assertFails(addDoc(collection(anonymous(), 'errorReports'), report(S1)));
  });

  it('refuses oversized, unknown or backdated content', async () => {
    await assertFails(send(S1, { message: 'x'.repeat(501) }));
    await assertFails(send(S1, { stack: 'x'.repeat(4001) }));
    await assertFails(send(S1, { extra: 'x' }));
    await assertFails(send(S1, { createdAt: new Date(2020, 0, 1) }));
    await assertFails(send(S1, { code: 12 }));
  });

  it('only admins read and delete them', async () => {
    const ref = await send(S1);
    await assertFails(getDocs(collection(as(S1), 'errorReports')));
    await assertFails(getDocs(collection(as(COORD), 'errorReports')));
    await assertFails(deleteDoc(doc(as(S1), 'errorReports', ref.id)));
    await assertSucceeds(getDocs(collection(as(ADMIN), 'errorReports')));
    await assertFails(updateDoc(doc(as(ADMIN), 'errorReports', ref.id), { message: 'x' }));
    await assertSucceeds(deleteDoc(doc(as(ADMIN), 'errorReports', ref.id)));
  });
});
