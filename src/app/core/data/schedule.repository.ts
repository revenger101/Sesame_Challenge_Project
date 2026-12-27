import { inject, Injectable } from '@angular/core';
import { doc, query, runTransaction, serverTimestamp, setDoc, where, writeBatch } from 'firebase/firestore';
import type { Observable } from 'rxjs';

import type { AttendanceSheet, Booking, Slot, Team, Workshop } from '../../domain/models';
import type { Interval } from '../../domain/overlap';
import { formatDate } from '../../shared/format';
import { FIRESTORE } from '../firebase/firebase.providers';
import { commitInChunks, liveDoc, liveQuery, withoutId } from '../firebase/firestore-utils';
import { AppError } from '../i18n/fr';
import { SessionService } from '../session/session.service';

import { addAudit, addNotification, refs } from './refs';

export class SlotTakenError extends AppError {
  constructor() {
    super('Ce créneau vient d’être réservé par une autre équipe.');
  }
}

/** Workshops, expert slots, bookings and attendance sheets. */
@Injectable({ providedIn: 'root' })
export class ScheduleRepository {
  private readonly db = inject(FIRESTORE);
  private readonly session = inject(SessionService);

  private actor(): string {
    const email = this.session.email();
    if (!email) throw new AppError('Session expirée, reconnectez-vous.');
    return email;
  }

  // ── Workshops ────────────────────────────────────────────────────────────

  watchWorkshops(eid: string): Observable<Workshop[]> {
    return liveQuery<Workshop>(refs.workshops(this.db, eid));
  }

  /** Creates or updates a workshop; a change notifies the people concerned (spec 6). */
  async saveWorkshop(
    eid: string,
    workshop: Omit<Workshop, 'id'> & { id?: string },
    notifyEmails: readonly string[],
    before: Workshop | null,
  ): Promise<void> {
    const ref = workshop.id ? refs.workshop(this.db, eid, workshop.id) : doc(refs.workshops(this.db, eid));
    const batch = writeBatch(this.db);
    const data = withoutId(workshop);
    batch.set(
      ref,
      { ...data, updatedAt: serverTimestamp(), ...(before ? {} : { createdAt: serverTimestamp() }) },
      { merge: true },
    );
    addAudit(this.db, batch, eid, this.actor(), {
      action: before ? 'workshop.update' : 'workshop.create',
      path: ref.path,
      before: before ? { title: before.title, start: before.start, end: before.end, room: before.room } : null,
      after: { title: data.title, start: data.start, end: data.end, room: data.room },
    });
    const scheduleChanged =
      !before ||
      before.start.getTime() !== data.start.getTime() ||
      before.end.getTime() !== data.end.getTime() ||
      before.room !== data.room;
    if (scheduleChanged) {
      addNotification(this.db, batch, eid, this.actor(), {
        toEmails: notifyEmails,
        title: before ? `Atelier modifié : ${data.title}` : `Nouvel atelier : ${data.title}`,
        body: `${formatDate(data.start, 'range', data.end)} · ${data.room || 'salle à confirmer'}`,
        kind: 'workshop',
        link: '/app/calendar',
      });
    }
    await batch.commit();
  }

  async deleteWorkshop(eid: string, workshop: Workshop, notifyEmails: readonly string[]): Promise<void> {
    const batch = writeBatch(this.db);
    batch.delete(refs.workshop(this.db, eid, workshop.id));
    addAudit(this.db, batch, eid, this.actor(), {
      action: 'workshop.delete',
      path: `editions/${eid}/workshops/${workshop.id}`,
      before: { title: workshop.title, start: workshop.start, end: workshop.end },
    });
    addNotification(this.db, batch, eid, this.actor(), {
      toEmails: notifyEmails,
      title: `Atelier annulé : ${workshop.title}`,
      body: `L’atelier du ${formatDate(workshop.start, 'range', workshop.end)} est annulé.`,
      kind: 'workshop',
      link: '/app/calendar',
    });
    await batch.commit();
  }

  // ── Expert slots ─────────────────────────────────────────────────────────

  watchSlots(eid: string): Observable<Slot[]> {
    return liveQuery<Slot>(refs.slots(this.db, eid));
  }

  async createSlots(
    eid: string,
    expert: { email: string; name: string },
    intervals: readonly Interval[],
    location: string,
  ): Promise<number> {
    const ops = intervals.map(
      (i) => (b: ReturnType<typeof writeBatch>) =>
        b.set(doc(refs.slots(this.db, eid)), {
          expertEmail: expert.email,
          expertName: expert.name,
          start: i.start,
          end: i.end,
          location,
          booked: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
    );
    await commitInChunks(this.db, ops);
    return intervals.length;
  }

  /** Changes the place of a slot; a booked slot's meeting is updated in the same batch. */
  async updateSlotLocation(eid: string, slot: Slot, location: string): Promise<void> {
    const batch = writeBatch(this.db);
    batch.update(refs.slot(this.db, eid, slot.id), { location, updatedAt: serverTimestamp() });
    if (slot.booked) batch.update(refs.booking(this.db, eid, slot.id), { location, updatedAt: serverTimestamp() });
    await batch.commit();
  }

  async deleteFreeSlots(eid: string, slots: readonly Slot[]): Promise<void> {
    const free = slots.filter((s) => !s.booked);
    await commitInChunks(
      this.db,
      free.map((s) => (b) => b.delete(refs.slot(this.db, eid, s.id))),
    );
  }

  // ── Bookings ─────────────────────────────────────────────────────────────

  watchTeamBookings(eid: string, teamId: string): Observable<Booking[]> {
    return liveQuery<Booking>(query(refs.bookings(this.db, eid), where('teamId', '==', teamId)));
  }

  watchExpertBookings(eid: string, expertEmail: string): Observable<Booking[]> {
    return liveQuery<Booking>(query(refs.bookings(this.db, eid), where('expertEmail', '==', expertEmail)));
  }

  watchAllBookings(eid: string): Observable<Booking[]> {
    return liveQuery<Booking>(refs.bookings(this.db, eid));
  }

  /**
   * Rule 4: books a slot in one transaction (create booking + flip `booked`).
   * Two taps at the same time: one wins, the other gets SlotTakenError.
   */
  async book(
    eid: string,
    slotId: string,
    team: Pick<Team, 'id' | 'name' | 'memberEmails'>,
    topic: string,
  ): Promise<void> {
    const actor = this.actor();
    const slotRef = refs.slot(this.db, eid, slotId);
    let booked: Slot | null = null;
    try {
      await runTransaction(this.db, async (tx) => {
        const snap = await tx.get(slotRef);
        if (!snap.exists()) throw new AppError('Ce créneau a été supprimé.');
        const slot = snap.data() as Omit<Slot, 'id'> & { start: { toDate(): Date }; end: { toDate(): Date } };
        if (slot.booked) throw new SlotTakenError();
        tx.set(refs.booking(this.db, eid, slotId), {
          slotId,
          teamId: team.id,
          teamName: team.name,
          teamEmails: team.memberEmails,
          bookedByEmail: actor,
          expertEmail: slot.expertEmail,
          start: slot.start,
          end: slot.end,
          location: slot.location,
          topic: topic.trim(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(slotRef, { booked: true, updatedAt: serverTimestamp() });
        booked = { ...slot, id: slotId, start: slot.start.toDate(), end: slot.end.toDate() } as Slot;
      });
    } catch (err) {
      // A concurrent booking can also surface as a rules refusal.
      if ((err as { code?: string }).code === 'permission-denied') throw new SlotTakenError();
      throw err;
    }
    const slot = booked as Slot | null;
    if (slot) {
      const batch = writeBatch(this.db);
      addNotification(this.db, batch, eid, actor, {
        toEmails: [slot.expertEmail, ...team.memberEmails],
        title: `Rendez-vous réservé : ${team.name}`,
        body: `${formatDate(slot.start, 'range', slot.end)}${slot.location ? ' · ' + slot.location : ''}${topic ? ' — ' + topic : ''}`,
        kind: 'booking',
        link: '/app/slots',
        slotId,
      });
      await batch.commit().catch((e) => console.warn('Notification failed', e));
    }
  }

  /** Rule 5: only the expert (or staff) cancels; the slot becomes free again. */
  async cancelBooking(eid: string, booking: Booking, reason: string): Promise<void> {
    const batch = writeBatch(this.db);
    batch.delete(refs.booking(this.db, eid, booking.slotId));
    batch.update(refs.slot(this.db, eid, booking.slotId), { booked: false, updatedAt: serverTimestamp() });
    addAudit(this.db, batch, eid, this.actor(), {
      action: 'booking.cancel',
      path: `editions/${eid}/bookings/${booking.slotId}`,
      before: { teamId: booking.teamId, teamName: booking.teamName, start: booking.start },
      reason,
    });
    addNotification(this.db, batch, eid, this.actor(), {
      toEmails: [...(booking.teamEmails ?? [booking.bookedByEmail]), booking.expertEmail],
      title: 'Rendez-vous annulé',
      body: `Le rendez-vous du ${formatDate(booking.start, 'range', booking.end)} est annulé.${reason ? ' Motif : ' + reason : ''}`,
      kind: 'booking',
      link: '/app/slots',
      slotId: booking.slotId,
    });
    await batch.commit();
  }

  /** Moves a booking to another free slot of the same expert, atomically. */
  async moveBooking(eid: string, booking: Booking, toSlotId: string, reason: string): Promise<void> {
    const actor = this.actor();
    const toRef = refs.slot(this.db, eid, toSlotId);
    let target: { start: Date; end: Date; location: string } | null = null;
    await runTransaction(this.db, async (tx) => {
      const snap = await tx.get(toRef);
      if (!snap.exists()) throw new AppError('Le créneau cible n’existe plus.');
      const slot = snap.data() as {
        booked: boolean;
        expertEmail: string;
        start: { toDate(): Date };
        end: { toDate(): Date };
        location: string;
      };
      if (slot.booked) throw new SlotTakenError();
      tx.delete(refs.booking(this.db, eid, booking.slotId));
      tx.update(refs.slot(this.db, eid, booking.slotId), { booked: false, updatedAt: serverTimestamp() });
      tx.set(refs.booking(this.db, eid, toSlotId), {
        slotId: toSlotId,
        teamId: booking.teamId,
        teamName: booking.teamName,
        teamEmails: booking.teamEmails ?? [],
        bookedByEmail: booking.bookedByEmail,
        expertEmail: slot.expertEmail,
        start: slot.start,
        end: slot.end,
        location: slot.location,
        topic: booking.topic,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.update(toRef, { booked: true, updatedAt: serverTimestamp() });
      target = { start: slot.start.toDate(), end: slot.end.toDate(), location: slot.location };
    });
    const moved = target as { start: Date; end: Date; location: string } | null;
    const batch = writeBatch(this.db);
    addAudit(this.db, batch, eid, actor, {
      action: 'booking.move',
      path: `editions/${eid}/bookings/${toSlotId}`,
      before: { slotId: booking.slotId, start: booking.start },
      after: { slotId: toSlotId, start: moved?.start ?? null },
      reason,
    });
    if (moved) {
      addNotification(this.db, batch, eid, actor, {
        toEmails: [...(booking.teamEmails ?? [booking.bookedByEmail]), booking.expertEmail],
        title: 'Rendez-vous déplacé',
        body: `Nouveau créneau : ${formatDate(moved.start, 'range', moved.end)}${moved.location ? ' · ' + moved.location : ''}.${reason ? ' Motif : ' + reason : ''}`,
        kind: 'booking',
        link: '/app/slots',
        slotId: toSlotId,
      });
    }
    await batch.commit();
  }

  async updateTopic(eid: string, booking: Booking, topic: string): Promise<void> {
    await setDoc(
      refs.booking(this.db, eid, booking.slotId),
      { topic: topic.trim(), updatedAt: serverTimestamp() },
      { merge: true },
    );
  }

  // ── Attendance ───────────────────────────────────────────────────────────

  watchAttendance(eid: string): Observable<AttendanceSheet[]> {
    return liveQuery<AttendanceSheet>(refs.attendance(this.db, eid));
  }

  watchAttendanceSheet(eid: string, id: string): Observable<AttendanceSheet | null> {
    return liveDoc<AttendanceSheet>(refs.attendanceSheet(this.db, eid, id));
  }

  async saveAttendance(eid: string, sheet: Omit<AttendanceSheet, 'updatedByEmail' | 'updatedAt'>): Promise<void> {
    await setDoc(refs.attendanceSheet(this.db, eid, sheet.id), {
      ...withoutId(sheet),
      updatedByEmail: this.actor(),
      updatedAt: serverTimestamp(),
    });
  }
}
