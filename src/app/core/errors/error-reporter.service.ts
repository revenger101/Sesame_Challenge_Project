import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { addDoc, serverTimestamp } from 'firebase/firestore';

import {
  describeError,
  ERROR_LIMITS,
  errorSignature,
  isWorthReporting,
  type ErrorReport,
} from '../../domain/error-report';
import { refs } from '../data/refs';
import { FIRESTORE } from '../firebase/firebase.providers';
import { SessionService } from '../session/session.service';
import { APP_VERSION } from '../version';

/** An error that repeats in a loop must not use up the daily quota of writes. */
const MAX_PER_VISIT = 10;

/**
 * Sends technical errors to the admins (Administration → Erreurs signalées).
 * Each problem is sent once per visit, and only for people of an edition: the
 * rules refuse the others.
 */
@Injectable({ providedIn: 'root' })
export class ErrorReporter {
  private readonly db = inject(FIRESTORE);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly sent = new Set<string>();

  report(err: unknown): void {
    try {
      const editionId = this.session.editionId();
      const actorEmail = this.session.email();
      if (!editionId || !actorEmail || this.session.status() !== 'ready' || !isWorthReporting(err)) return;

      const details = describeError(err);
      const signature = errorSignature(details);
      if (this.sent.has(signature) || this.sent.size >= MAX_PER_VISIT) return;
      this.sent.add(signature);

      const report: Omit<ErrorReport, 'id' | 'createdAt'> = {
        ...details,
        editionId,
        actorEmail,
        // Without the query string, which may carry a one-time code.
        page: this.router.url.split(/[?#]/)[0].slice(0, ERROR_LIMITS.page),
        version: APP_VERSION,
        platform: Capacitor.getPlatform(),
        userAgent: navigator.userAgent.slice(0, ERROR_LIMITS.userAgent),
      };
      addDoc(refs.errorReports(this.db), { ...report, createdAt: serverTimestamp() }).catch((e) =>
        console.warn('Error report not sent', e),
      );
    } catch (e) {
      // Reporting an error must never cause another one.
      console.warn('Error report not sent', e);
    }
  }
}
