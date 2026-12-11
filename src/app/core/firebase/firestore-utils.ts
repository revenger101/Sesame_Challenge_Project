import {
  onSnapshot,
  Timestamp,
  writeBatch,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Query,
  type WriteBatch,
} from 'firebase/firestore';
import { Observable } from 'rxjs';

/** Recursively converts Firestore Timestamps to JS Dates. */
export function toDates<T>(value: unknown): T {
  if (value instanceof Timestamp) return value.toDate() as T;
  if (Array.isArray(value)) return value.map((v) => toDates(v)) as T;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = toDates(v);
    return out as T;
  }
  return value as T;
}

/** Document data with its id; pending server timestamps are estimated locally. */
export function fromSnap<T>(snap: DocumentSnapshot): T {
  return { ...toDates<object>(snap.data({ serverTimestamps: 'estimate' })), id: snap.id } as T;
}

export function liveDoc<T>(ref: DocumentReference): Observable<T | null> {
  return new Observable<T | null>((sub) =>
    onSnapshot(
      ref,
      (snap) => sub.next(snap.exists() ? fromSnap<T>(snap) : null),
      (err) => sub.error(err),
    ),
  );
}

export interface DocWithMeta<T> {
  data: T | null;
  /** Local changes not yet acknowledged by the server (offline grading). */
  pendingWrites: boolean;
  fromCache: boolean;
}

export function liveDocWithMeta<T>(ref: DocumentReference): Observable<DocWithMeta<T>> {
  return new Observable<DocWithMeta<T>>((sub) =>
    onSnapshot(
      ref,
      { includeMetadataChanges: true },
      (snap) =>
        sub.next({
          data: snap.exists() ? fromSnap<T>(snap) : null,
          pendingWrites: snap.metadata.hasPendingWrites,
          fromCache: snap.metadata.fromCache,
        }),
      (err) => sub.error(err),
    ),
  );
}

export function liveQuery<T>(q: Query): Observable<T[]> {
  return new Observable<T[]>((sub) =>
    onSnapshot(
      q,
      (snap) => sub.next(snap.docs.map((d) => fromSnap<T>(d))),
      (err) => sub.error(err),
    ),
  );
}

/** Removes `id` (stored as the document id, not as a field). */
export function withoutId<T extends { id?: string }>(model: T): Omit<T, 'id'> {
  const { id: _id, ...rest } = model;
  return rest;
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Applies many writes in batches (Firestore limit: 500 writes per batch).
 * Each operation receives the batch to write into; `perBatch` must account for
 * operations that write more than one document.
 */
export async function commitInChunks(
  db: Firestore,
  operations: ((batch: WriteBatch) => void)[],
  perBatch = 450,
): Promise<void> {
  for (const group of chunk(operations, perBatch)) {
    const batch = writeBatch(db);
    for (const op of group) op(batch);
    await batch.commit();
  }
}
