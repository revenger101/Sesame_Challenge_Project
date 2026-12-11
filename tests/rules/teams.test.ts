import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

import {
  COORD,
  EID,
  EVAL,
  EVAL2,
  ISIPA,
  OUTSIDER,
  S1,
  S2,
  S3,
  S4,
  S5,
  SUP,
  as,
  past,
  seed,
  setupEnv,
  teamDoc,
  testEnv,
} from './setup';

beforeAll(setupEnv);
afterAll(() => testEnv().cleanup());

// These helpers mirror the batches written by src/app/core/data/teams.repository.ts.
function createTeam(
  db: Firestore,
  email: string,
  program: string,
  teamId: string,
  extra: Record<string, unknown> = {},
) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'editions', EID, 'teams', teamId), { ...teamDoc(teamId, { [email]: { program } }), ...extra });
  batch.update(doc(db, 'editions', EID, 'roster', email), { teamId, updatedAt: serverTimestamp() });
  return batch.commit();
}

function invite(db: Firestore, from: string, teamId: string, to: string) {
  return setDoc(doc(db, 'editions', EID, 'invitations', `${teamId}__${to}`), {
    teamId,
    teamName: 'Team',
    toEmail: to,
    fromEmail: from,
    fromName: 'X',
    status: 'pending',
    createdAt: serverTimestamp(),
    respondedAt: null,
  });
}

function accept(db: Firestore, email: string, program: string, teamId: string) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'editions', EID, 'invitations', `${teamId}__${email}`), {
    status: 'accepted',
    respondedAt: serverTimestamp(),
  });
  batch.update(
    doc(db, 'editions', EID, 'teams', teamId),
    'memberEmails',
    arrayUnion(email),
    new FieldPath('members', email),
    { firstName: 'X', lastName: 'Y', program },
    new FieldPath('programCounts', program),
    increment(1),
    'updatedAt',
    serverTimestamp(),
  );
  batch.update(doc(db, 'editions', EID, 'roster', email), { teamId, updatedAt: serverTimestamp() });
  return batch.commit();
}

function leave(db: Firestore, email: string, program: string, teamId: string, lastOfProgram: boolean) {
  const batch = writeBatch(db);
  batch.update(
    doc(db, 'editions', EID, 'teams', teamId),
    'memberEmails',
    arrayRemove(email),
    new FieldPath('members', email),
    deleteField(),
    new FieldPath('programCounts', program),
    lastOfProgram ? deleteField() : increment(-1),
    'updatedAt',
    serverTimestamp(),
  );
  batch.update(doc(db, 'editions', EID, 'roster', email), { teamId: null, updatedAt: serverTimestamp() });
  return batch.commit();
}

describe('rule 2: own team only', () => {
  beforeEach(() => seed());

  it('members, supervisor, assigned evaluators and staff read the team', async () => {
    await assertSucceeds(getDoc(doc(as(S1), 'editions', EID, 'teams', 't1')));
    await assertSucceeds(getDoc(doc(as(SUP), 'editions', EID, 'teams', 't1')));
    await assertSucceeds(getDoc(doc(as(EVAL), 'editions', EID, 'teams', 't1')));
    await assertSucceeds(getDoc(doc(as(COORD), 'editions', EID, 'teams', 't1')));
    await assertFails(getDoc(doc(as(S5), 'editions', EID, 'teams', 't1')));
    await assertFails(getDoc(doc(as(EVAL2), 'editions', EID, 'teams', 't1')));
  });

  it('a student with a pending invitation reads that team (to check it before accepting)', async () => {
    await invite(as(S1), S1, 't1', S3);
    await assertSucceeds(getDoc(doc(as(S3), 'editions', EID, 'teams', 't1')));
    await assertFails(getDoc(doc(as(S3), 'editions', EID, 'teams', 't2')));
    await assertFails(
      getDocs(query(collection(as(S3), 'editions', EID, 'teams'), where('memberEmails', 'array-contains', S1))),
    );
    await updateDoc(doc(as(S3), 'editions', EID, 'invitations', `t1__${S3}`), {
      status: 'declined',
      respondedAt: serverTimestamp(),
    });
    await assertFails(getDoc(doc(as(S3), 'editions', EID, 'teams', 't1')));
  });

  it('queries must be restricted to what the user may see', async () => {
    await assertFails(getDocs(collection(as(S1), 'editions', EID, 'teams')));
    await assertSucceeds(
      getDocs(query(collection(as(SUP), 'editions', EID, 'teams'), where('supervisorEmail', '==', SUP))),
    );
    await assertSucceeds(
      getDocs(query(collection(as(EVAL), 'editions', EID, 'teams'), where('evaluatorEmails', 'array-contains', EVAL))),
    );
    await assertSucceeds(getDocs(collection(as(COORD), 'editions', EID, 'teams')));
  });
});

describe('creating, joining and leaving a team (rule 3)', () => {
  beforeEach(() => seed());

  it('a student without a team creates one with themself as only member', async () => {
    await assertSucceeds(createTeam(as(S3), S3, 'ING4', 'tNew'));
  });

  it('refuses a second team, fake members or staff-only fields', async () => {
    await assertFails(createTeam(as(S1), S1, 'ING4', 'tDup'));
    await assertFails(createTeam(as(S3), S3, 'LM3', 'tFake'));
    await assertFails(createTeam(as(S3), S3, 'ING4', 'tSup', { supervisorEmail: SUP }));
    await assertFails(createTeam(as(S3), S3, 'ING4', 'tFin', { finalist: true }));
  });

  it('joins through a pending invitation accepted in the same batch', async () => {
    await assertSucceeds(invite(as(S1), S1, 't1', S4));
    await assertSucceeds(accept(as(S4), S4, 'LM3', 't1'));
    const t1 = await getDoc(doc(as(S4), 'editions', EID, 'teams', 't1'));
    expect(t1.data()?.['programCounts']).toEqual({ ING4: 1, LM3: 2 });
  });

  it('cannot join without an invitation or with a forged program', async () => {
    await assertFails(accept(as(S3), S3, 'ING4', 't1'));
    await assertSucceeds(invite(as(S1), S1, 't1', S3));
    await assertFails(accept(as(S3), S3, 'LM3', 't1'));
  });

  it('block mode refuses joins over a program maximum or mixing an isolated program', async () => {
    await assertSucceeds(invite(as(S1), S1, 't1', ISIPA));
    await assertFails(accept(as(ISIPA), ISIPA, 'ISIPA', 't1'));
  });

  it('flag mode lets the join through (the dashboard flags it)', async () => {
    await seed({ enforcement: 'flag' });
    await assertSucceeds(invite(as(S1), S1, 't1', ISIPA));
    await assertSucceeds(accept(as(ISIPA), ISIPA, 'ISIPA', 't1'));
  });

  it('a member leaves; the last member deletes the team', async () => {
    await assertSucceeds(leave(as(S2), S2, 'LM3', 't1', true));
    const db = as(S5);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'editions', EID, 'teams', 't2'));
    batch.update(doc(db, 'editions', EID, 'roster', S5), { teamId: null });
    await assertSucceeds(batch.commit());
  });

  it('cannot remove someone else', async () => {
    const db = as(S1);
    const batch = writeBatch(db);
    batch.update(
      doc(db, 'editions', EID, 'teams', 't1'),
      'memberEmails',
      arrayRemove(S2),
      new FieldPath('members', S2),
      deleteField(),
    );
    await assertFails(batch.commit());
  });

  it('after the deadline only staff change teams', async () => {
    await seed({ deadline: past(1) });
    await assertFails(createTeam(as(S3), S3, 'ING4', 'tLate'));
    await assertFails(leave(as(S2), S2, 'LM3', 't1', true));
    await assertFails(updateDoc(doc(as(S1), 'editions', EID, 'teams', 't1'), { name: 'Late rename' }));
    await assertFails(
      updateDoc(doc(as(S1), 'editions', EID, 'teams', 't1'), {
        sheet: { title: 'x', need: '', solution: '', moodleUrl: '' },
      }),
    );
    await assertSucceeds(updateDoc(doc(as(COORD), 'editions', EID, 'teams', 't1'), { name: 'Coord rename' }));
  });

  it('members edit the name and the project sheet, nothing else', async () => {
    await assertSucceeds(updateDoc(doc(as(S1), 'editions', EID, 'teams', 't1'), { name: 'Nouvelle équipe' }));
    await assertSucceeds(
      updateDoc(doc(as(S1), 'editions', EID, 'teams', 't1'), {
        sheet: { title: 'T', need: 'N', solution: 'S', moodleUrl: 'https://m' },
      }),
    );
    await assertFails(updateDoc(doc(as(S1), 'editions', EID, 'teams', 't1'), { depositStatus: 'deposited' }));
    await assertFails(updateDoc(doc(as(S1), 'editions', EID, 'teams', 't1'), { prizeRank: 1 }));
    await assertFails(updateDoc(doc(as(S5), 'editions', EID, 'teams', 't1'), { name: 'Hijack' }));
  });
});

describe('invitations', () => {
  beforeEach(() => seed());

  it('only a member invites, with the deterministic id', async () => {
    await assertSucceeds(invite(as(S1), S1, 't1', S3));
    await assertFails(invite(as(S5), S5, 't1', S4));
    await assertFails(
      setDoc(doc(as(S1), 'editions', EID, 'invitations', 'random'), {
        teamId: 't1',
        toEmail: S4,
        fromEmail: S1,
        status: 'pending',
      }),
    );
  });

  it('only an active student of the edition can be invited', async () => {
    await assertFails(invite(as(S1), S1, 't1', EVAL));
    await assertFails(invite(as(S1), S1, 't1', 'nobody@sesame.com.tn'));
    await assertFails(invite(as(S1), S1, 't1', OUTSIDER));
    await assertSucceeds(invite(as(S1), S1, 't1', S4));
  });

  it('the invitee reads and answers once; others cannot read', async () => {
    await invite(as(S1), S1, 't1', S3);
    await assertSucceeds(getDoc(doc(as(S3), 'editions', EID, 'invitations', `t1__${S3}`)));
    await assertSucceeds(
      getDocs(query(collection(as(S3), 'editions', EID, 'invitations'), where('toEmail', '==', S3))),
    );
    await assertFails(getDoc(doc(as(S5), 'editions', EID, 'invitations', `t1__${S3}`)));
    await assertSucceeds(
      updateDoc(doc(as(S3), 'editions', EID, 'invitations', `t1__${S3}`), {
        status: 'declined',
        respondedAt: serverTimestamp(),
      }),
    );
    await assertFails(updateDoc(doc(as(S3), 'editions', EID, 'invitations', `t1__${S3}`), { status: 'accepted' }));
  });

  it('a team member cancels an invitation', async () => {
    await invite(as(S1), S1, 't1', S3);
    await assertSucceeds(updateDoc(doc(as(S2), 'editions', EID, 'invitations', `t1__${S3}`), { status: 'cancelled' }));
  });
});

describe('advice', () => {
  beforeEach(() => seed());

  it('an assigned evaluator writes advice that the team reads', async () => {
    const ref = doc(as(EVAL), 'editions', EID, 'teams', 't1', 'advice', 'a1');
    await assertSucceeds(
      setDoc(ref, {
        text: 'Précisez le marché',
        evaluatorEmail: EVAL,
        evaluatorName: 'Eval',
        evaluationId: 'ev1',
        stage: 'week',
        at: serverTimestamp(),
      }),
    );
    await assertSucceeds(getDocs(collection(as(S1), 'editions', EID, 'teams', 't1', 'advice')));
    await assertFails(getDocs(collection(as(S5), 'editions', EID, 'teams', 't1', 'advice')));
    await assertFails(
      setDoc(doc(as(EVAL2), 'editions', EID, 'teams', 't1', 'advice', 'a2'), { text: 'x', evaluatorEmail: EVAL2 }),
    );
  });
});
