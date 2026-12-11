import { computed, inject, Injectable, type Signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, distinctUntilChanged, of, shareReplay, startWith, switchMap, type Observable } from 'rxjs';

import type {
  AttendanceSheet,
  Booking,
  Evaluation,
  Invitation,
  RosterEntry,
  Slot,
  StudentResult,
  Team,
  Workshop,
} from '../../domain/models';
import { SessionService } from '../session/session.service';
import { UiService } from '../ui/ui.service';

import { EvaluationsRepository } from './evaluations.repository';
import { RosterRepository } from './roster.repository';
import { ScheduleRepository } from './schedule.repository';
import { TeamsRepository } from './teams.repository';

/**
 * Live data of the current edition, shared by all pages: one Firestore listener
 * per collection, opened on first use and closed when no page needs it.
 * `undefined` means "loading".
 *
 * Staff streams read whole collections (allowed by the rules for staff only);
 * personal streams are scoped to the signed-in user.
 */
@Injectable({ providedIn: 'root' })
export class EditionData {
  private readonly session = inject(SessionService);
  private readonly ui = inject(UiService);
  private readonly teamsRepo = inject(TeamsRepository);
  private readonly rosterRepo = inject(RosterRepository);
  private readonly scheduleRepo = inject(ScheduleRepository);
  private readonly evaluationsRepo = inject(EvaluationsRepository);

  private readonly editionId$ = toObservable(this.session.editionId).pipe(distinctUntilChanged());
  private readonly myEmail = this.session.email;
  private readonly myTeamId = computed(() => this.session.me()?.teamId ?? null);

  /** Re-subscribes when `key` changes; emits `undefined` while loading. */
  private stream<K, T>(
    key: Signal<K | null>,
    factory: (key: K) => Observable<T>,
    fallback: T,
  ): Observable<T | undefined> {
    return toObservable(key).pipe(
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      switchMap((k) =>
        k === null
          ? of(fallback)
          : factory(k).pipe(
              startWith(undefined),
              catchError((err) => {
                if (this.session.status() === 'ready') void this.ui.error(err);
                return of(fallback);
              }),
            ),
      ),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
  }

  private readonly eid = this.session.editionId;
  private readonly eidAndEmail = computed(() => {
    const eid = this.session.editionId();
    const email = this.myEmail();
    return eid && email ? { eid, email } : null;
  });
  private readonly eidAndTeam = computed(() => {
    const eid = this.session.editionId();
    const teamId = this.myTeamId();
    return eid && teamId ? { eid, teamId } : null;
  });

  // Staff (whole edition)
  readonly roster$ = this.stream<string, RosterEntry[]>(this.eid, (eid) => this.rosterRepo.watchAll(eid), []);
  readonly teams$ = this.stream<string, Team[]>(this.eid, (eid) => this.teamsRepo.watchAll(eid), []);
  readonly invitations$ = this.stream<string, Invitation[]>(
    this.eid,
    (eid) => this.teamsRepo.watchAllInvitations(eid),
    [],
  );
  readonly bookings$ = this.stream<string, Booking[]>(this.eid, (eid) => this.scheduleRepo.watchAllBookings(eid), []);
  readonly attendance$ = this.stream<string, AttendanceSheet[]>(
    this.eid,
    (eid) => this.scheduleRepo.watchAttendance(eid),
    [],
  );
  readonly evaluations$ = this.stream<string, Evaluation[]>(this.eid, (eid) => this.evaluationsRepo.watchAll(eid), []);
  readonly results$ = this.stream<string, StudentResult[]>(
    this.eid,
    (eid) => this.evaluationsRepo.watchResults(eid),
    [],
  );

  // Everyone in the edition
  readonly workshops$ = this.stream<string, Workshop[]>(this.eid, (eid) => this.scheduleRepo.watchWorkshops(eid), []);
  readonly slots$ = this.stream<string, Slot[]>(this.eid, (eid) => this.scheduleRepo.watchSlots(eid), []);

  // Personal
  readonly myTeam$ = this.stream<{ eid: string; teamId: string }, Team | null>(
    this.eidAndTeam,
    (k) => this.teamsRepo.watch(k.eid, k.teamId),
    null,
  );
  readonly myTeamBookings$ = this.stream<{ eid: string; teamId: string }, Booking[]>(
    this.eidAndTeam,
    (k) => this.scheduleRepo.watchTeamBookings(k.eid, k.teamId),
    [],
  );
  readonly myTeamInvitations$ = this.stream<{ eid: string; teamId: string }, Invitation[]>(
    this.eidAndTeam,
    (k) => this.teamsRepo.watchTeamInvitations(k.eid, k.teamId),
    [],
  );
  readonly myInvitations$ = this.stream<{ eid: string; email: string }, Invitation[]>(
    this.eidAndEmail,
    (k) => this.teamsRepo.watchMyInvitations(k.eid, k.email),
    [],
  );
  readonly supervisedTeams$ = this.stream<{ eid: string; email: string }, Team[]>(
    this.eidAndEmail,
    (k) => this.teamsRepo.watchSupervised(k.eid, k.email),
    [],
  );
  readonly evaluatedTeams$ = this.stream<{ eid: string; email: string }, Team[]>(
    this.eidAndEmail,
    (k) => this.teamsRepo.watchEvaluated(k.eid, k.email),
    [],
  );
  readonly myEvaluations$ = this.stream<{ eid: string; email: string }, Evaluation[]>(
    this.eidAndEmail,
    (k) => this.evaluationsRepo.watchMine(k.eid, k.email),
    [],
  );
  readonly expertBookings$ = this.stream<{ eid: string; email: string }, Booking[]>(
    this.eidAndEmail,
    (k) => this.scheduleRepo.watchExpertBookings(k.eid, k.email),
    [],
  );
}

/** `toSignal` shortcut for components: `undefined` while loading. */
export function live<T>(source: Observable<T | undefined>): Signal<T | undefined> {
  return toSignal(source, { initialValue: undefined });
}

/**
 * Like `live`, but listens only while `condition` is true (e.g. the person has
 * the role the data is for); otherwise yields `fallback` without a listener.
 */
export function liveWhen<T>(
  condition: Signal<boolean>,
  source: Observable<T | undefined>,
  fallback: T,
): Signal<T | undefined> {
  return toSignal(toObservable(condition).pipe(switchMap((on) => (on ? source : of(fallback)))), {
    initialValue: undefined,
  });
}
