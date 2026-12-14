import { computed, inject, Injectable } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { limit, orderBy, query } from 'firebase/firestore';
import { catchError, of, startWith, switchMap } from 'rxjs';

import { groupReports, type ErrorGroup, type ErrorReport } from '../../domain/error-report';
import { FIRESTORE } from '../firebase/firebase.providers';
import { commitInChunks, liveQuery } from '../firebase/firestore-utils';
import { SessionService } from '../session/session.service';

import { refs } from './refs';

const MAX = 100;

/** Technical errors sent by the devices, for the admins only. Deleted after 30 days by the notification job. */
@Injectable({ providedIn: 'root' })
export class ErrorReportsRepository {
  private readonly db = inject(FIRESTORE);
  private readonly session = inject(SessionService);

  private readonly forAdmin = computed(() => this.session.status() === 'ready' && this.session.isAdmin());

  private readonly reports = toSignal(
    toObservable(this.forAdmin).pipe(
      switchMap((admin) =>
        admin
          ? liveQuery<ErrorReport>(query(refs.errorReports(this.db), orderBy('createdAt', 'desc'), limit(MAX))).pipe(
              startWith(undefined),
              catchError((err) => {
                console.error(err);
                return of([] as ErrorReport[]);
              }),
            )
          : of([] as ErrorReport[]),
      ),
    ),
    { initialValue: undefined },
  );

  /** Undefined while loading. */
  readonly groups = computed(() => {
    const reports = this.reports();
    return reports && groupReports(reports);
  });

  remove(group: ErrorGroup): Promise<void> {
    return commitInChunks(
      this.db,
      group.reports.map((r) => (batch) => batch.delete(refs.errorReport(this.db, r.id))),
    );
  }
}
