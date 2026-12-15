import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, getDocs, collection, setDoc, updateDoc } from 'firebase/firestore';

import {
  ADMIN,
  ARCHIVED,
  COORD,
  EID,
  OUTSIDER,
  S1,
  S3,
  SUP,
  anonymous,
  as,
  seed,
  setupEnv,
  testEnv,
  uidOf,
} from './setup';

beforeAll(setupEnv);
afterAll(() => testEnv().cleanup());
beforeEach(() => seed());

describe('identity', () => {
  it('an address written with capitals is the same person', async () => {
    const mixed = as(S1.toUpperCase());
    await assertSucceeds(getDoc(doc(mixed, 'editions', EID, 'roster', S1)));
    await assertSucceeds(setDoc(doc(mixed, 'users', `uid-${S1.toUpperCase()}`), { email: S1 }));
    await assertFails(getDoc(doc(as(OUTSIDER.toUpperCase()), 'editions', EID, 'roster', S1)));
  });
});

describe('editions and config', () => {
  it('signed-in users read editions; anonymous users cannot', async () => {
    await assertSucceeds(getDoc(doc(as(S1), 'editions', EID)));
    await assertFails(getDoc(doc(anonymous(), 'editions', EID)));
    await assertFails(getDoc(doc(as(S1, false), 'editions', EID)));
  });

  it('only the admin creates an edition', async () => {
    const data = {
      name: 'x',
      year: 2028,
      phase: 'setup',
      archived: false,
      dates: {},
      teamRules: {},
      grading: {},
      booking: {},
    };
    await assertSucceeds(setDoc(doc(as(ADMIN), 'editions', 'e2028'), data));
    await assertFails(setDoc(doc(as(COORD), 'editions', 'e2029'), data));
  });

  it('the coordinator edits settings but cannot archive', async () => {
    await assertSucceeds(updateDoc(doc(as(COORD), 'editions', EID), { phase: 'teamsLocked' }));
    await assertFails(updateDoc(doc(as(COORD), 'editions', EID), { archived: true }));
    await assertFails(updateDoc(doc(as(S1), 'editions', EID), { phase: 'closed' }));
    await assertSucceeds(updateDoc(doc(as(ADMIN), 'editions', EID), { archived: true }));
  });

  it('only the admin writes the app config', async () => {
    await assertSucceeds(setDoc(doc(as(ADMIN), 'config', 'app'), { activeEditionId: EID }));
    await assertFails(setDoc(doc(as(COORD), 'config', 'app'), { activeEditionId: 'x' }));
  });
});

describe('admins', () => {
  it('a user can check whether they are admin, not list admins', async () => {
    await assertSucceeds(getDoc(doc(as(S1), 'admins', S1)));
    await assertFails(getDoc(doc(as(S1), 'admins', ADMIN)));
    await assertFails(getDocs(collection(as(COORD), 'admins')));
    await assertSucceeds(getDocs(collection(as(ADMIN), 'admins')));
  });

  it('an admin adds others but cannot remove themself', async () => {
    await assertFails(setDoc(doc(as(COORD), 'admins', S1), { email: S1, addedByEmail: COORD }));
    await assertSucceeds(setDoc(doc(as(ADMIN), 'admins', COORD), { email: COORD, addedByEmail: ADMIN }));
    await assertFails(deleteDoc(doc(as(ADMIN), 'admins', ADMIN)));
    await assertSucceeds(deleteDoc(doc(as(ADMIN), 'admins', COORD)));
  });
});

describe('roster (rule 1: sign-up allowlist)', () => {
  it('a person reads only their own entry; staff list everything', async () => {
    await assertSucceeds(getDoc(doc(as(S1), 'editions', EID, 'roster', S1)));
    await assertFails(getDoc(doc(as(S1), 'editions', EID, 'roster', S3)));
    await assertFails(getDocs(collection(as(S1), 'editions', EID, 'roster')));
    await assertSucceeds(getDocs(collection(as(COORD), 'editions', EID, 'roster')));
    await assertFails(getDoc(doc(as(OUTSIDER), 'editions', EID, 'roster', S1)));
  });

  it('a verified account links itself to the entry matching its email', async () => {
    await assertSucceeds(
      updateDoc(doc(as(S1), 'editions', EID, 'roster', S1), { uid: uidOf(S1), linkedAt: new Date() }),
    );
    await assertFails(updateDoc(doc(as(S1, false), 'editions', EID, 'roster', S1), { uid: uidOf(S1) }));
    await assertFails(updateDoc(doc(as(S1), 'editions', EID, 'roster', S1), { uid: 'someone-else' }));
    await assertFails(updateDoc(doc(as(S1), 'editions', EID, 'roster', S3), { uid: uidOf(S1) }));
  });

  it('a student cannot change their own roles, program or team directly', async () => {
    await assertFails(updateDoc(doc(as(S1), 'editions', EID, 'roster', S1), { roles: ['student', 'coordinator'] }));
    await assertFails(updateDoc(doc(as(S1), 'editions', EID, 'roster', S1), { program: 'LM3' }));
    await assertFails(updateDoc(doc(as(S3), 'editions', EID, 'roster', S3), { teamId: 't1' }));
  });

  it('only the admin grants the coordinator role', async () => {
    const entry = {
      email: 'new@sesame.com.tn',
      firstName: 'N',
      lastName: 'N',
      program: null,
      roles: ['coordinator'],
      uid: null,
      teamId: null,
      active: true,
    };
    await assertFails(setDoc(doc(as(COORD), 'editions', EID, 'roster', entry.email), entry));
    await assertSucceeds(
      setDoc(doc(as(COORD), 'editions', EID, 'roster', entry.email), { ...entry, roles: ['evaluator'] }),
    );
    await assertSucceeds(
      setDoc(doc(as(ADMIN), 'editions', EID, 'roster', 'other@sesame.com.tn'), {
        ...entry,
        email: 'other@sesame.com.tn',
      }),
    );
    await assertFails(
      updateDoc(doc(as(COORD), 'editions', EID, 'roster', SUP), { roles: ['supervisor', 'coordinator'] }),
    );
  });
});

describe('users', () => {
  it('nobody receives the notifications of someone else', async () => {
    const mine = (email: string, verified = true) => doc(as(email, verified), 'users', uidOf(email), 'devices', 'tok');
    const device = { token: 'tok', platform: 'android', email: S1 };
    // My own device, with the address of another person.
    await assertFails(setDoc(mine(S3), device));
    // An account opened with the address of another person, never confirmed.
    await assertFails(setDoc(mine(S1, false), device));
    await assertFails(setDoc(mine(S1), { ...device, token: 'another' }));
    await assertSucceeds(setDoc(mine(S1), device));
    await assertFails(updateDoc(mine(S1), { email: S3 }));
    await assertSucceeds(deleteDoc(mine(S1)));
  });

  it('a user writes only their own profile and devices', async () => {
    await assertSucceeds(setDoc(doc(as(S1), 'users', uidOf(S1)), { email: S1, displayName: 'S1' }));
    await assertFails(setDoc(doc(as(S1), 'users', uidOf(S3)), { email: S3 }));
    await assertFails(setDoc(doc(as(S1), 'users', uidOf(S1)), { email: S3 }));
    const device = { token: 'tok', platform: 'web', email: S1 };
    await assertSucceeds(setDoc(doc(as(S1), 'users', uidOf(S1), 'devices', 'tok'), device));
    await assertFails(setDoc(doc(as(S3), 'users', uidOf(S1), 'devices', 'tok'), device));
    await assertFails(getDoc(doc(as(S3), 'users', uidOf(S1), 'devices', 'tok')));
  });
});

describe('rule 9: archived editions are read-only except for the admin', () => {
  it('blocks staff writes and allows reads', async () => {
    await assertSucceeds(getDoc(doc(as(COORD), 'editions', ARCHIVED, 'teams', 't1')));
    await assertFails(updateDoc(doc(as(COORD), 'editions', ARCHIVED, 'teams', 't1'), { name: 'x' }));
    await assertFails(setDoc(doc(as(COORD), 'editions', ARCHIVED, 'workshops', 'w'), { title: 'x' }));
    await assertSucceeds(updateDoc(doc(as(ADMIN), 'editions', ARCHIVED, 'teams', 't1'), { name: 'x' }));
  });
});
