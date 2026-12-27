import {
  collection,
  doc,
  serverTimestamp,
  type CollectionReference,
  type DocumentReference,
  type Firestore,
  type WriteBatch,
} from 'firebase/firestore';

import { canonicalJson } from '../../domain/json';
import type { NotificationKind } from '../../domain/models';
import { chunk } from '../firebase/firestore-utils';

type Col = CollectionReference;
type Doc = DocumentReference;

/** Every Firestore path of the data model, in one place. */
export const refs = {
  config: (db: Firestore): Doc => doc(db, 'config', 'app'),
  admins: (db: Firestore): Col => collection(db, 'admins'),
  admin: (db: Firestore, email: string): Doc => doc(db, 'admins', email),
  user: (db: Firestore, uid: string): Doc => doc(db, 'users', uid),
  device: (db: Firestore, uid: string, token: string): Doc => doc(db, 'users', uid, 'devices', token),
  queue: (db: Firestore): Col => collection(db, 'notificationQueue'),

  errorReports: (db: Firestore): Col => collection(db, 'errorReports'),
  errorReport: (db: Firestore, id: string): Doc => doc(db, 'errorReports', id),

  editions: (db: Firestore): Col => collection(db, 'editions'),
  edition: (db: Firestore, eid: string): Doc => doc(db, 'editions', eid),
  roster: (db: Firestore, eid: string): Col => collection(db, 'editions', eid, 'roster'),
  person: (db: Firestore, eid: string, email: string): Doc => doc(db, 'editions', eid, 'roster', email),
  teams: (db: Firestore, eid: string): Col => collection(db, 'editions', eid, 'teams'),
  team: (db: Firestore, eid: string, teamId: string): Doc => doc(db, 'editions', eid, 'teams', teamId),
  advice: (db: Firestore, eid: string, teamId: string): Col =>
    collection(db, 'editions', eid, 'teams', teamId, 'advice'),
  invitations: (db: Firestore, eid: string): Col => collection(db, 'editions', eid, 'invitations'),
  invitation: (db: Firestore, eid: string, id: string): Doc => doc(db, 'editions', eid, 'invitations', id),
  workshops: (db: Firestore, eid: string): Col => collection(db, 'editions', eid, 'workshops'),
  workshop: (db: Firestore, eid: string, id: string): Doc => doc(db, 'editions', eid, 'workshops', id),
  slots: (db: Firestore, eid: string): Col => collection(db, 'editions', eid, 'slots'),
  slot: (db: Firestore, eid: string, id: string): Doc => doc(db, 'editions', eid, 'slots', id),
  bookings: (db: Firestore, eid: string): Col => collection(db, 'editions', eid, 'bookings'),
  booking: (db: Firestore, eid: string, slotId: string): Doc => doc(db, 'editions', eid, 'bookings', slotId),
  attendance: (db: Firestore, eid: string): Col => collection(db, 'editions', eid, 'attendance'),
  attendanceSheet: (db: Firestore, eid: string, id: string): Doc => doc(db, 'editions', eid, 'attendance', id),
  evaluations: (db: Firestore, eid: string): Col => collection(db, 'editions', eid, 'evaluations'),
  evaluation: (db: Firestore, eid: string, id: string): Doc => doc(db, 'editions', eid, 'evaluations', id),
  notes: (db: Firestore, eid: string, evalId: string): Doc =>
    doc(db, 'editions', eid, 'evaluations', evalId, 'private', 'notes'),
  results: (db: Firestore, eid: string): Col => collection(db, 'editions', eid, 'results'),
  result: (db: Firestore, eid: string, email: string): Doc => doc(db, 'editions', eid, 'results', email),
  audit: (db: Firestore, eid: string): Col => collection(db, 'editions', eid, 'audit'),
};

export interface AuditInput {
  action: string;
  path: string;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

/** Adds an append-only audit entry to a batch (traceability, spec section 10). */
export function addAudit(
  db: Firestore,
  batch: WriteBatch,
  eid: string,
  actorEmail: string,
  entry: AuditInput,
  id?: string,
): void {
  const ref = id ? doc(refs.audit(db, eid), id) : doc(refs.audit(db, eid));
  batch.set(ref, {
    actorEmail,
    action: entry.action,
    path: entry.path,
    before: entry.before ?? null,
    after: entry.after ?? null,
    reason: entry.reason ?? null,
    at: serverTimestamp(),
  });
}

export interface NotificationInput {
  toEmails: readonly string[];
  title: string;
  body: string;
  kind: NotificationKind;
  link?: string | null;
  /**
   * What the notice is about. Outside the staff the rules require it: a person only
   * notifies the members of this team, or the team and expert of this meeting.
   */
  teamId?: string;
  slotId?: string;
}

/**
 * Queues a notification (in-app inbox, push and e-mail sent by the GitHub job).
 * The author is left out; recipients are de-duplicated and split by 300.
 */
export function addNotification(
  db: Firestore,
  batch: WriteBatch,
  eid: string,
  actorEmail: string,
  n: NotificationInput,
): void {
  const recipients = [...new Set(n.toEmails.map((e) => e.toLowerCase()))].filter((e) => e && e !== actorEmail);
  for (const group of chunk(recipients, 300)) {
    batch.set(doc(refs.queue(db)), {
      editionId: eid,
      toEmails: group,
      title: n.title.slice(0, 140),
      body: n.body.slice(0, 1000),
      kind: n.kind,
      link: n.link ?? null,
      ...(n.teamId ? { teamId: n.teamId } : {}),
      ...(n.slotId ? { slotId: n.slotId } : {}),
      createdByEmail: actorEmail,
      channels: ['push', 'email'],
      createdAt: serverTimestamp(),
      sentAt: null,
    });
  }
}

/** Only the keys whose values differ, for compact audit entries. */
export function diffObjects(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (canonicalJson(before[key]) !== canonicalJson(after[key])) {
      b[key] = before[key] ?? null;
      a[key] = after[key] ?? null;
    }
  }
  return { before: b, after: a };
}
