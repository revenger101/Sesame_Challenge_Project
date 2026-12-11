import { computed, inject, Injectable } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { serverTimestamp, setDoc } from 'firebase/firestore';
import { catchError, of, switchMap } from 'rxjs';

import type { QueuedNotification } from '../../domain/models';
import { EditionsRepository } from '../data/editions.repository';
import { refs } from '../data/refs';
import { FIRESTORE } from '../firebase/firebase.providers';
import { liveDoc } from '../firebase/firestore-utils';
import { SessionService } from '../session/session.service';

interface UserProfile {
  id: string;
  inboxSeenAt?: Date | null;
}

/**
 * In-app inbox: the notifications addressed to me (the same queue the push job
 * sends). Queue documents are immutable, so "read" is a single `inboxSeenAt`
 * date on my profile.
 */
@Injectable({ providedIn: 'root' })
export class InboxService {
  private readonly db = inject(FIRESTORE);
  private readonly session = inject(SessionService);
  private readonly editions = inject(EditionsRepository);

  private readonly ready = computed(() =>
    this.session.status() === 'ready' ? { email: this.session.email(), uid: this.session.user()?.uid ?? null } : null,
  );

  readonly items = toSignal(
    toObservable(this.ready).pipe(
      switchMap((r) =>
        r?.email
          ? this.editions.watchInbox(r.email).pipe(catchError(() => of([] as QueuedNotification[])))
          : of([] as QueuedNotification[]),
      ),
    ),
    { initialValue: [] as QueuedNotification[] },
  );

  private readonly profile = toSignal(
    toObservable(this.ready).pipe(
      switchMap((r) =>
        r?.uid ? liveDoc<UserProfile>(refs.user(this.db, r.uid)).pipe(catchError(() => of(null))) : of(null),
      ),
    ),
    { initialValue: null },
  );

  readonly seenAt = computed(() => this.profile()?.inboxSeenAt ?? null);

  readonly unread = computed(() => {
    const seen = this.seenAt()?.getTime() ?? 0;
    return this.items().filter((n) => (n.createdAt?.getTime() ?? 0) > seen).length;
  });

  async markAllSeen(): Promise<void> {
    const uid = this.session.user()?.uid;
    const email = this.session.email();
    if (!uid || !email || this.unread() === 0) return;
    await setDoc(refs.user(this.db, uid), { email, inboxSeenAt: serverTimestamp() }, { merge: true });
  }
}
