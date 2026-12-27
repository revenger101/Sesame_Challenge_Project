import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

import { COORD, EID, EXPERT, S1, S2, S5, as, future, seed, setupEnv, testEnv } from './setup';

beforeAll(setupEnv);
afterAll(() => testEnv().cleanup());
beforeEach(() => seed());

// Mirrors SlotsRepository.book(): read the slot, then create the booking and flip `booked`.
// The app refuses a booked slot before writing; here we always write so that the
// rules themselves are what refuses the second team.
function book(db: Firestore, email: string, teamId: string, slotId: string) {
  return runTransaction(db, async (tx) => {
    const slotRef = doc(db, 'editions', EID, 'slots', slotId);
    const slot = await tx.get(slotRef);
    const s = slot.data()!;
    const team = await tx.get(doc(db, 'editions', EID, 'teams', teamId));
    tx.set(doc(db, 'editions', EID, 'bookings', slotId), {
      slotId,
      teamId,
      teamName: 'Team',
      teamEmails: team.data()?.['memberEmails'] ?? [],
      bookedByEmail: email,
      expertEmail: s['expertEmail'],
      start: s['start'],
      end: s['end'],
      location: s['location'],
      topic: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    tx.update(slotRef, { booked: true, updatedAt: serverTimestamp() });
  });
}

function cancel(db: Firestore, slotId: string) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'editions', EID, 'bookings', slotId));
  batch.update(doc(db, 'editions', EID, 'slots', slotId), { booked: false, updatedAt: serverTimestamp() });
  return batch.commit();
}

describe('slots', () => {
  it('everyone in the edition sees slots', async () => {
    await assertSucceeds(getDocs(collection(as(S1), 'editions', EID, 'slots')));
  });

  it('the expert publishes their own free slots only', async () => {
    const slot = {
      expertEmail: EXPERT,
      expertName: 'Expert',
      start: future(3),
      end: future(3.04),
      location: 'B',
      booked: false,
    };
    await assertSucceeds(setDoc(doc(as(EXPERT), 'editions', EID, 'slots', 'n1'), slot));
    await assertFails(setDoc(doc(as(EXPERT), 'editions', EID, 'slots', 'n2'), { ...slot, booked: true }));
    await assertFails(
      setDoc(doc(as(EXPERT), 'editions', EID, 'slots', 'n3'), { ...slot, expertEmail: 'other@tsp.fr' }),
    );
    await assertFails(setDoc(doc(as(S1), 'editions', EID, 'slots', 'n4'), slot));
    await assertSucceeds(setDoc(doc(as(COORD), 'editions', EID, 'slots', 'n5'), slot));
  });

  it('a booked slot keeps its times', async () => {
    await assertFails(updateDoc(doc(as(EXPERT), 'editions', EID, 'slots', 'slot3'), { start: future(4) }));
    await assertSucceeds(updateDoc(doc(as(EXPERT), 'editions', EID, 'slots', 'slot1'), { location: 'C2' }));
  });

  it('booked cannot be flipped without a booking', async () => {
    await assertFails(updateDoc(doc(as(S1), 'editions', EID, 'slots', 'slot1'), { booked: true }));
    await assertFails(updateDoc(doc(as(EXPERT), 'editions', EID, 'slots', 'slot1'), { booked: true }));
  });
});

describe('rule 4: one booking per slot', () => {
  it('a team member books a free slot in one transaction', async () => {
    await assertSucceeds(book(as(S1), S1, 't1', 'slot1'));
    const slot = await getDoc(doc(as(S1), 'editions', EID, 'slots', 'slot1'));
    expect(slot.data()?.['booked']).toBe(true);
  });

  it('the second team gets "slot taken"', async () => {
    await book(as(S1), S1, 't1', 'slot1');
    await assertFails(book(as(S5), S5, 't2', 'slot1'));
  });

  it('cannot book for another team or when booking is closed', async () => {
    await assertFails(book(as(S1), S1, 't2', 'slot1'));
    await seed({ bookingEnabled: false });
    await assertFails(book(as(S1), S1, 't1', 'slot1'));
  });

  it('cannot overwrite an existing booking', async () => {
    await assertFails(
      setDoc(doc(as(S1), 'editions', EID, 'bookings', 'slot3'), {
        slotId: 'slot3',
        teamId: 't1',
        bookedByEmail: S1,
        expertEmail: EXPERT,
      }),
    );
  });
});

describe('rule 5: only the expert (and staff) change a booking', () => {
  it('students cannot cancel, the expert can', async () => {
    await assertFails(cancel(as(S5), 'slot3'));
    await assertSucceeds(cancel(as(EXPERT), 'slot3'));
  });

  it('staff can cancel too, and cannot leave the slot inconsistent', async () => {
    const db = as(COORD);
    await assertFails(
      writeBatch(db)
        .delete(doc(db, 'editions', EID, 'bookings', 'slot3'))
        .commit(),
    );
    await assertSucceeds(cancel(as(COORD), 'slot3'));
  });

  it('the expert updates the topic but not the slot or the times', async () => {
    await assertSucceeds(updateDoc(doc(as(EXPERT), 'editions', EID, 'bookings', 'slot3'), { topic: 'Business model' }));
    await assertFails(updateDoc(doc(as(EXPERT), 'editions', EID, 'bookings', 'slot3'), { start: future(5) }));
  });

  it('the booking team edits only the topic of its own meeting', async () => {
    await assertSucceeds(
      updateDoc(doc(as(S5), 'editions', EID, 'bookings', 'slot3'), { topic: 'Pitch', updatedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(doc(as(S5), 'editions', EID, 'bookings', 'slot3'), { topic: 'Pitch', location: 'Ailleurs' }),
    );
    await assertFails(updateDoc(doc(as(S5), 'editions', EID, 'bookings', 'slot3'), { teamId: 't1' }));
    await assertFails(updateDoc(doc(as(S5), 'editions', EID, 'bookings', 'slot3'), { topic: 'x'.repeat(1001) }));
    await assertFails(updateDoc(doc(as(S1), 'editions', EID, 'bookings', 'slot3'), { topic: 'Pas mon équipe' }));
  });
});

describe('booking visibility', () => {
  it('a team sees only its own bookings', async () => {
    await assertSucceeds(getDoc(doc(as(S5), 'editions', EID, 'bookings', 'slot3')));
    await assertFails(getDoc(doc(as(S1), 'editions', EID, 'bookings', 'slot3')));
    await assertSucceeds(getDocs(query(collection(as(S2), 'editions', EID, 'bookings'), where('teamId', '==', 't1'))));
    await assertFails(getDocs(query(collection(as(S2), 'editions', EID, 'bookings'), where('teamId', '==', 't2'))));
    await assertSucceeds(
      getDocs(query(collection(as(EXPERT), 'editions', EID, 'bookings'), where('expertEmail', '==', EXPERT))),
    );
  });
});
