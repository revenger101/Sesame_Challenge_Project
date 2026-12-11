import { inject, Injectable } from '@angular/core';
import {
  arrayRemove,
  arrayUnion,
  doc,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import type { Observable } from 'rxjs';

import { evaluationAuditId } from '../../domain/ids';
import {
  fullName,
  type Evaluation,
  type EvaluationStage,
  type EvaluationStatus,
  type IndividualScore,
  type RosterEntry,
  type ScoreMap,
  type StudentResult,
  type Team,
} from '../../domain/models';
import { formatDate } from '../../shared/format';
import { FIRESTORE } from '../firebase/firebase.providers';
import { commitInChunks, liveDoc, liveDocWithMeta, liveQuery, type DocWithMeta } from '../firebase/firestore-utils';
import { AppError } from '../i18n/fr';
import { SessionService } from '../session/session.service';

import { addAudit, addNotification, refs } from './refs';

export interface ScoresInput {
  status: EvaluationStatus;
  groupScores: ScoreMap;
  individualScores: Record<string, IndividualScore>;
}

/** Evaluations, internal notes and published results. */
@Injectable({ providedIn: 'root' })
export class EvaluationsRepository {
  private readonly db = inject(FIRESTORE);
  private readonly session = inject(SessionService);

  private actor(): string {
    const email = this.session.email();
    if (!email) throw new AppError('Session expirée, reconnectez-vous.');
    return email;
  }

  watchAll(eid: string): Observable<Evaluation[]> {
    return liveQuery<Evaluation>(refs.evaluations(this.db, eid));
  }

  watchMine(eid: string, email: string): Observable<Evaluation[]> {
    return liveQuery<Evaluation>(query(refs.evaluations(this.db, eid), where('evaluatorEmail', '==', email)));
  }

  watchOne(eid: string, id: string): Observable<DocWithMeta<Evaluation>> {
    return liveDocWithMeta<Evaluation>(refs.evaluation(this.db, eid, id));
  }

  // ── Assignment (staff) ───────────────────────────────────────────────────

  async assign(
    eid: string,
    team: Team,
    stage: EvaluationStage,
    evaluators: readonly RosterEntry[],
    schedule: { scheduledAt: Date | null; room: string },
    existing: readonly Evaluation[],
  ): Promise<number> {
    const batch = writeBatch(this.db);
    let created = 0;
    for (const evaluator of evaluators) {
      if (existing.some((e) => e.teamId === team.id && e.stage === stage && e.evaluatorEmail === evaluator.email))
        continue;
      const ref = doc(refs.evaluations(this.db, eid));
      batch.set(ref, {
        stage,
        teamId: team.id,
        teamName: team.name,
        evaluatorEmail: evaluator.email,
        evaluatorName: fullName(evaluator),
        status: 'todo',
        locked: false,
        groupScores: {},
        individualScores: {},
        members: team.members,
        scheduledAt: schedule.scheduledAt,
        room: schedule.room,
        validatedAt: null,
        revision: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addAudit(this.db, batch, eid, this.actor(), {
        action: 'evaluation.assign',
        path: ref.path,
        after: { teamId: team.id, stage, evaluatorEmail: evaluator.email },
      });
      created += 1;
    }
    if (created === 0) return 0;
    // Grants the evaluators read access to the team (rule 2).
    batch.update(refs.team(this.db, eid, team.id), {
      evaluatorEmails: arrayUnion(...evaluators.map((e) => e.email)),
      updatedAt: serverTimestamp(),
    });
    addNotification(this.db, batch, eid, this.actor(), {
      toEmails: evaluators.map((e) => e.email),
      title: 'Nouvelle évaluation',
      body: `Équipe « ${team.name} »${schedule.scheduledAt ? ' — ' + formatDate(schedule.scheduledAt) : ''}${schedule.room ? ' · ' + schedule.room : ''}.`,
      kind: 'evaluation',
      link: '/app/evaluations',
    });
    await batch.commit();
    return created;
  }

  async unassign(eid: string, ev: Evaluation, all: readonly Evaluation[]): Promise<void> {
    if (ev.locked) throw new AppError('Rouvrez d’abord cette évaluation validée.');
    const batch = writeBatch(this.db);
    batch.delete(refs.evaluation(this.db, eid, ev.id));
    const stillAssigned = all.some(
      (e) => e.id !== ev.id && e.teamId === ev.teamId && e.evaluatorEmail === ev.evaluatorEmail,
    );
    if (!stillAssigned) {
      batch.update(refs.team(this.db, eid, ev.teamId), {
        evaluatorEmails: arrayRemove(ev.evaluatorEmail),
        updatedAt: serverTimestamp(),
      });
    }
    addAudit(this.db, batch, eid, this.actor(), {
      action: 'evaluation.unassign',
      path: `editions/${eid}/evaluations/${ev.id}`,
      before: { teamId: ev.teamId, stage: ev.stage, evaluatorEmail: ev.evaluatorEmail },
    });
    await batch.commit();
  }

  async reschedule(eid: string, ev: Evaluation, scheduledAt: Date | null, room: string): Promise<void> {
    const batch = writeBatch(this.db);
    this.staffChange(batch, eid, ev, { scheduledAt, room }, 'evaluation.schedule', null);
    addNotification(this.db, batch, eid, this.actor(), {
      toEmails: [ev.evaluatorEmail],
      title: 'Évaluation replanifiée',
      body: `Équipe « ${ev.teamName} » : ${scheduledAt ? formatDate(scheduledAt) : 'horaire à confirmer'}${room ? ' · ' + room : ''}.`,
      kind: 'evaluation',
      link: '/app/evaluations',
    });
    await batch.commit();
  }

  /** Refreshes the member snapshot (team changed after assignment). */
  async syncMembers(eid: string, ev: Evaluation, team: Team): Promise<void> {
    const batch = writeBatch(this.db);
    this.staffChange(batch, eid, ev, { members: team.members, teamName: team.name }, 'evaluation.syncMembers', null);
    await batch.commit();
  }

  // ── Grading (evaluator) ──────────────────────────────────────────────────

  /**
   * Saves a draft. Not awaited by the form: with the offline cache the write is
   * applied locally at once and synchronised when the network is back.
   */
  saveDraft(eid: string, ev: Evaluation, input: ScoresInput): Promise<void> {
    return updateDoc(refs.evaluation(this.db, eid, ev.id), {
      status: input.status,
      groupScores: input.groupScores,
      individualScores: input.individualScores,
      updatedAt: serverTimestamp(),
    });
  }

  /** Validate → lock. Afterwards only staff can change it, with an audit entry (rule 7). */
  validate(eid: string, ev: Evaluation, input: ScoresInput): Promise<void> {
    return updateDoc(refs.evaluation(this.db, eid, ev.id), {
      status: input.status,
      groupScores: input.groupScores,
      individualScores: input.individualScores,
      locked: true,
      validatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // ── Staff changes ────────────────────────────────────────────────────────

  /**
   * A staff change. On a locked evaluation the revision is incremented and an
   * audit entry with the matching id is written in the same batch (rule 7).
   */
  private staffChange(
    batch: WriteBatch,
    eid: string,
    ev: Evaluation,
    changes: Record<string, unknown>,
    action: string,
    reason: string | null,
  ): void {
    const before: Record<string, unknown> = {};
    for (const key of Object.keys(changes)) before[key] = (ev as unknown as Record<string, unknown>)[key] ?? null;
    if (ev.locked) {
      const revision = ev.revision + 1;
      batch.update(refs.evaluation(this.db, eid, ev.id), { ...changes, revision, updatedAt: serverTimestamp() });
      addAudit(
        this.db,
        batch,
        eid,
        this.actor(),
        { action, path: `editions/${eid}/evaluations/${ev.id}`, before, after: changes, reason },
        evaluationAuditId(ev.id, revision),
      );
    } else {
      batch.update(refs.evaluation(this.db, eid, ev.id), { ...changes, updatedAt: serverTimestamp() });
      addAudit(this.db, batch, eid, this.actor(), {
        action,
        path: `editions/${eid}/evaluations/${ev.id}`,
        before,
        after: changes,
        reason,
      });
    }
  }

  async reopen(eid: string, ev: Evaluation, reason: string): Promise<void> {
    if (!ev.locked) return;
    const batch = writeBatch(this.db);
    this.staffChange(
      batch,
      eid,
      ev,
      { locked: false, status: 'in_progress', validatedAt: null },
      'evaluation.reopen',
      reason,
    );
    addNotification(this.db, batch, eid, this.actor(), {
      toEmails: [ev.evaluatorEmail],
      title: 'Évaluation rouverte',
      body: `L’évaluation de l’équipe « ${ev.teamName} » a été rouverte. Motif : ${reason}`,
      kind: 'evaluation',
      link: `/app/evaluations/${ev.id}`,
    });
    await batch.commit();
  }

  /** Staff correction of scores or status, possibly on a locked evaluation. */
  async correct(eid: string, ev: Evaluation, input: ScoresInput & { locked: boolean }, reason: string): Promise<void> {
    const batch = writeBatch(this.db);
    this.staffChange(
      batch,
      eid,
      ev,
      {
        status: input.status,
        groupScores: input.groupScores,
        individualScores: input.individualScores,
        locked: input.locked,
        ...(input.locked && !ev.locked ? { validatedAt: serverTimestamp() } : {}),
      },
      'evaluation.correct',
      reason,
    );
    await batch.commit();
  }

  async setStatus(eid: string, ev: Evaluation, status: EvaluationStatus, reason: string | null): Promise<void> {
    const batch = writeBatch(this.db);
    this.staffChange(batch, eid, ev, { status }, 'evaluation.status', reason);
    await batch.commit();
  }

  // ── Internal notes (evaluators and staff only) ───────────────────────────

  watchNotes(eid: string, evalId: string): Observable<{ id: string; text: string } | null> {
    return liveDoc<{ id: string; text: string }>(refs.notes(this.db, eid, evalId));
  }

  saveNotes(eid: string, evalId: string, text: string): Promise<void> {
    return setDoc(refs.notes(this.db, eid, evalId), {
      text,
      updatedByEmail: this.actor(),
      updatedAt: serverTimestamp(),
    });
  }

  // ── Results ──────────────────────────────────────────────────────────────

  watchResults(eid: string): Observable<StudentResult[]> {
    return liveQuery<StudentResult & { id: string }>(refs.results(this.db, eid));
  }

  /** Writes the computed results (staff only). Results of people no longer in a team are removed. */
  async publishResults(
    eid: string,
    results: readonly StudentResult[],
    previous: readonly StudentResult[],
  ): Promise<void> {
    const actor = this.actor();
    const keep = new Set(results.map((r) => r.email));
    const ops: ((b: WriteBatch) => void)[] = results.map(
      (r) => (b) =>
        b.set(refs.result(this.db, eid, r.email), { ...r, computedAt: serverTimestamp(), computedByEmail: actor }),
    );
    for (const old of previous) {
      if (!keep.has(old.email)) ops.push((b) => b.delete(refs.result(this.db, eid, old.email)));
    }
    ops.push((b) =>
      addAudit(this.db, b, eid, actor, {
        action: 'results.publish',
        path: `editions/${eid}/results`,
        after: {
          count: results.length,
          complete: results.filter((r) => r.status === 'complete').length,
        },
      }),
    );
    await commitInChunks(this.db, ops);
  }
}
