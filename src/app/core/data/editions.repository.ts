import { inject, Injectable } from '@angular/core';
import {
  deleteDoc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { Observable } from 'rxjs';

import type { AdminEntry, AuditEntry, Edition, QueuedNotification } from '../../domain/models';
import { FIRESTORE } from '../firebase/firebase.providers';
import { fromSnap, liveQuery, withoutId } from '../firebase/firestore-utils';
import { AppError } from '../i18n/fr';
import { SessionService } from '../session/session.service';

import { addAudit, addNotification, diffObjects, refs, type NotificationInput } from './refs';

/** Editions, global settings, admins, audit log and notification inbox. */
@Injectable({ providedIn: 'root' })
export class EditionsRepository {
  private readonly db = inject(FIRESTORE);
  private readonly session = inject(SessionService);

  private actor(): string {
    const email = this.session.email();
    if (!email) throw new AppError('Session expirée, reconnectez-vous.');
    return email;
  }

  async list(): Promise<Edition[]> {
    const snap = await getDocs(refs.editions(this.db));
    return snap.docs.map((d) => fromSnap<Edition>(d)).sort((a, b) => b.year - a.year);
  }

  watchAll(): Observable<Edition[]> {
    return liveQuery<Edition>(refs.editions(this.db));
  }

  /** Creates an edition with a readable id (`e2027`, `e2027-2`…). */
  async create(settings: Omit<Edition, 'id'>): Promise<string> {
    let id = `e${settings.year}`;
    for (let n = 2; (await getDoc(refs.edition(this.db, id))).exists(); n++) id = `e${settings.year}-${n}`;
    const batch = writeBatch(this.db);
    batch.set(refs.edition(this.db, id), {
      ...settings,
      archived: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    addAudit(this.db, batch, id, this.actor(), {
      action: 'edition.create',
      path: `editions/${id}`,
      after: { name: settings.name, year: settings.year },
    });
    await batch.commit();
    return id;
  }

  async update(edition: Edition, settings: Omit<Edition, 'id'>, reason?: string): Promise<void> {
    const { createdAt: _c, updatedAt: _u, ...beforeRest } = withoutId(edition);
    const { createdAt: _c2, updatedAt: _u2, ...afterRest } = settings;
    const diff = diffObjects(beforeRest, afterRest);
    if (Object.keys(diff.after).length === 0) return;
    const batch = writeBatch(this.db);
    batch.update(refs.edition(this.db, edition.id), { ...diff.after, updatedAt: serverTimestamp() });
    addAudit(this.db, batch, edition.id, this.actor(), {
      action: 'edition.update',
      path: `editions/${edition.id}`,
      ...diff,
      reason,
    });
    await batch.commit();
  }

  async patch(edition: Edition, changes: Partial<Omit<Edition, 'id'>>, action = 'edition.update'): Promise<void> {
    const before: Record<string, unknown> = {};
    for (const key of Object.keys(changes)) before[key] = (edition as unknown as Record<string, unknown>)[key];
    const batch = writeBatch(this.db);
    batch.update(refs.edition(this.db, edition.id), { ...changes, updatedAt: serverTimestamp() });
    addAudit(this.db, batch, edition.id, this.actor(), {
      action,
      path: `editions/${edition.id}`,
      before,
      after: changes,
    });
    await batch.commit();
  }

  async setActive(editionId: string): Promise<void> {
    await setDoc(refs.config(this.db), { activeEditionId: editionId, updatedAt: serverTimestamp() }, { merge: true });
    this.session.setActiveEditionId(editionId);
  }

  // Admins (global)
  watchAdmins(): Observable<AdminEntry[]> {
    return liveQuery<AdminEntry>(refs.admins(this.db));
  }

  async addAdmin(email: string): Promise<void> {
    const normalized = email.trim().toLowerCase();
    await setDoc(refs.admin(this.db, normalized), {
      email: normalized,
      addedByEmail: this.actor(),
      addedAt: serverTimestamp(),
    });
  }

  async removeAdmin(email: string): Promise<void> {
    if (email === this.actor()) throw new AppError('Vous ne pouvez pas retirer votre propre accès administrateur.');
    await deleteDoc(refs.admin(this.db, email));
  }

  // Audit log
  watchAudit(eid: string, max = 300): Observable<AuditEntry[]> {
    return liveQuery<AuditEntry>(query(refs.audit(this.db, eid), orderBy('at', 'desc'), limit(max)));
  }

  /** One-off read for exports (server first, local cache when offline). */
  async getAudit(eid: string, max = 5000): Promise<AuditEntry[]> {
    const snap = await getDocs(query(refs.audit(this.db, eid), orderBy('at', 'desc'), limit(max)));
    return snap.docs.map((d) => fromSnap<AuditEntry>(d));
  }

  // Notifications
  watchInbox(email: string, max = 50): Observable<QueuedNotification[]> {
    return liveQuery<QueuedNotification>(
      query(refs.queue(this.db), where('toEmails', 'array-contains', email), orderBy('createdAt', 'desc'), limit(max)),
    );
  }

  async broadcast(eid: string, n: NotificationInput): Promise<void> {
    if (n.toEmails.length === 0) throw new AppError('Aucun destinataire.');
    const batch = writeBatch(this.db);
    addNotification(this.db, batch, eid, this.actor(), n);
    addAudit(this.db, batch, eid, this.actor(), {
      action: 'notification.broadcast',
      path: 'notificationQueue',
      after: { title: n.title, recipients: n.toEmails.length },
    });
    await batch.commit();
  }
}
