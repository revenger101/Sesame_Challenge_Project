import { computed, inject, Injectable, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { onAuthStateChanged, reload, signOut, type User } from 'firebase/auth';
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { filter, firstValueFrom } from 'rxjs';

import { isRegistrationOpen, isSheetEditable } from '../../domain/edition-defaults';
import type { AppRole, Edition, RosterEntry } from '../../domain/models';
import { AUTH, FIRESTORE } from '../firebase/firebase.providers';
import { fromSnap } from '../firebase/firestore-utils';

export type SessionStatus = 'loading' | 'signedOut' | 'unverified' | 'notAllowed' | 'noEdition' | 'ready';

const EDITION_KEY = 'challenge.selectedEdition';

/**
 * Who is signed in, in which edition, with which roles.
 *
 * Roles come from the person's roster entry in the current edition (document id
 * = verified email), plus the global admin flag. The edition and roster entry
 * are live: a role change or an archive applies immediately on open phones.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly auth = inject(AUTH);
  private readonly db = inject(FIRESTORE);

  readonly user = signal<User | null>(null);
  readonly status = signal<SessionStatus>('loading');
  readonly isAdmin = signal(false);
  readonly activeEditionId = signal<string | null>(null);
  readonly editionId = signal<string | null>(null);
  readonly edition = signal<Edition | null>(null);
  readonly me = signal<RosterEntry | null>(null);

  readonly email = computed(() => this.user()?.email?.toLowerCase() ?? null);
  readonly roles = computed<AppRole[]>(() => {
    const me = this.me();
    const roles: AppRole[] = me?.active ? [...me.roles] : [];
    if (this.isAdmin()) roles.push('admin');
    return roles;
  });
  readonly isStaff = computed(() => this.isAdmin() || this.roles().includes('coordinator'));
  /** Archived editions are read-only for everyone but the admin (rule 9). */
  readonly readOnly = computed(() => !!this.edition()?.archived && !this.isAdmin());
  readonly isViewingActive = computed(() => this.editionId() !== null && this.editionId() === this.activeEditionId());
  readonly displayName = computed(() => {
    const me = this.me();
    return me ? `${me.firstName} ${me.lastName}`.trim() : (this.user()?.displayName ?? this.email() ?? '');
  });

  private readonly now = signal(new Date());
  readonly registrationOpen = computed(() => {
    const e = this.edition();
    return !!e && isRegistrationOpen(e, this.now());
  });
  readonly sheetEditable = computed(() => {
    const e = this.edition();
    return !!e && isSheetEditable(e, this.now());
  });

  private readonly status$ = toObservable(this.status);
  private unsubscribers: (() => void)[] = [];
  private readonly signOutHooks: (() => Promise<void>)[] = [];
  private generation = 0;

  constructor() {
    onAuthStateChanged(this.auth, (user) => void this.load(user));
    // Deadlines are evaluated against the clock: refresh it every minute.
    setInterval(() => this.now.set(new Date()), 60_000);
  }

  /** Resolves as soon as the session state is known (used by route guards). */
  whenResolved(): Promise<SessionStatus> {
    // The signal first: status$ follows it one step later, and would still say "ready" after a sign-out.
    const status = this.status();
    if (status !== 'loading') return Promise.resolve(status);
    return firstValueFrom(this.status$.pipe(filter((s) => s !== 'loading')));
  }

  hasRole(...roles: AppRole[]): boolean {
    const mine = this.roles();
    return roles.some((r) => mine.includes(r));
  }

  /** After the user clicked the verification link: reload the user and its token. */
  async refresh(): Promise<void> {
    const user = this.auth.currentUser;
    if (!user) return;
    await reload(user);
    await user.getIdToken(true);
    await this.load(this.auth.currentUser);
  }

  /** Work to do while still signed in (e.g. forget this device's push token). */
  onBeforeSignOut(hook: () => Promise<void>): void {
    this.signOutHooks.push(hook);
  }

  async signOut(): Promise<void> {
    await Promise.allSettled(this.signOutHooks.map((hook) => hook()));
    this.teardown();
    await signOut(this.auth);
    // Without waiting for the auth listener: the guards of the next page read the status.
    await this.load(null);
  }

  /** Admins can open any edition (past editions are read-only for others). */
  async switchEdition(editionId: string): Promise<void> {
    if (!this.isAdmin()) return;
    localStorage.setItem(EDITION_KEY, editionId);
    const gen = ++this.generation;
    this.teardown();
    this.status.set('loading');
    await this.attachEdition(editionId, gen);
  }

  /** Re-reads the active edition after the admin changed it. */
  setActiveEditionId(editionId: string): void {
    this.activeEditionId.set(editionId);
  }

  private teardown(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
  }

  private async load(user: User | null): Promise<void> {
    const gen = ++this.generation;
    this.teardown();
    this.user.set(user);
    this.me.set(null);
    this.edition.set(null);
    this.editionId.set(null);
    this.isAdmin.set(false);

    if (!user) {
      this.status.set('signedOut');
      return;
    }
    if (!user.emailVerified) {
      this.status.set('unverified');
      return;
    }
    this.status.set('loading');

    try {
      // The rules read `email_verified` from the ID token: make sure it is fresh.
      const token = await user.getIdTokenResult();
      if (token.claims['email_verified'] !== true) await user.getIdToken(true);

      const email = user.email!.toLowerCase();
      const [adminSnap, configSnap] = await Promise.all([
        getDoc(doc(this.db, 'admins', email)),
        getDoc(doc(this.db, 'config', 'app')),
      ]);
      if (gen !== this.generation) return;

      const isAdmin = adminSnap.exists();
      this.isAdmin.set(isAdmin);
      const active = (configSnap.data()?.['activeEditionId'] as string | undefined) ?? null;
      this.activeEditionId.set(active);
      void this.upsertProfile(user, email);

      const preferred = isAdmin ? localStorage.getItem(EDITION_KEY) : null;
      const editionId = preferred || active;
      if (!editionId) {
        this.status.set(isAdmin ? 'ready' : 'noEdition');
        return;
      }
      await this.attachEdition(editionId, gen);
    } catch (err) {
      console.error('Session load failed', err);
      if (gen === this.generation) this.status.set('notAllowed');
    }
  }

  private attachEdition(editionId: string, gen: number): Promise<void> {
    const user = this.user();
    const email = this.email();
    if (!user || !email) return Promise.resolve();
    this.editionId.set(editionId);

    return new Promise<void>((resolve) => {
      let editionLoaded = false;
      let meLoaded = false;
      const settle = () => {
        if (gen !== this.generation || !editionLoaded || !meLoaded) return;
        this.evaluate();
        resolve();
      };

      this.unsubscribers.push(
        onSnapshot(
          doc(this.db, 'editions', editionId),
          (snap) => {
            if (gen !== this.generation) return;
            this.edition.set(snap.exists() ? fromSnap<Edition>(snap) : null);
            editionLoaded = true;
            settle();
          },
          (err) => {
            console.error(err);
            editionLoaded = true;
            settle();
          },
        ),
        onSnapshot(
          doc(this.db, 'editions', editionId, 'roster', email),
          // Only server-confirmed states: a local, not yet committed write (creating or
          // joining a team sets my teamId) would otherwise open the team listeners before
          // the rules can see the change, and they would fail with permission-denied.
          { includeMetadataChanges: true },
          (snap) => {
            if (gen !== this.generation || snap.metadata.hasPendingWrites) return;
            const entry = snap.exists() ? fromSnap<RosterEntry>(snap) : null;
            // Metadata-only snapshots (cache → server) repeat the same data: keep the signal stable.
            if (!meLoaded || JSON.stringify(entry) !== JSON.stringify(this.me())) this.me.set(entry);
            meLoaded = true;
            // Rule 1: link the verified account to its roster entry on first sign-in.
            if (entry && entry.uid !== user.uid && !this.edition()?.archived) {
              void updateDoc(snap.ref, {
                uid: user.uid,
                linkedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }).catch((e) => console.warn('Roster link failed', e));
            }
            settle();
          },
          (err) => {
            console.error(err);
            meLoaded = true;
            settle();
          },
        ),
      );
    });
  }

  /** Decides the status from the loaded edition and roster entry; re-run on every change. */
  private evaluate(): void {
    const edition = this.edition();
    const me = this.me();
    // Only the people of an edition may read it: for anybody else it looks missing.
    if (this.isAdmin()) {
      this.status.set('ready');
    } else if (!me?.active) {
      this.status.set('notAllowed');
    } else if (!edition) {
      this.status.set('noEdition');
    } else {
      this.status.set('ready');
    }
  }

  private async upsertProfile(user: User, email: string): Promise<void> {
    try {
      await setDoc(
        doc(this.db, 'users', user.uid),
        { email, displayName: user.displayName ?? null, lastLoginAt: serverTimestamp() },
        { merge: true },
      );
    } catch (err) {
      console.warn('Profile update failed', err);
    }
  }
}
