import { inject, Injectable } from '@angular/core';
import {
  arrayRemove,
  arrayUnion,
  deleteDoc,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type WriteBatch,
} from 'firebase/firestore';
import type { Observable } from 'rxjs';

import type { AutoAssignPlan } from '../../domain/auto-assignment';
import { canJoin } from '../../domain/composition';
import { invitationId } from '../../domain/ids';
import {
  fullName,
  normalizeEmail,
  type Edition,
  type Invitation,
  type ProjectSheet,
  type RosterEntry,
  type Team,
  type TeamMember,
} from '../../domain/models';
import { FIRESTORE } from '../firebase/firebase.providers';
import { commitInChunks, fromSnap, liveDoc, liveQuery } from '../firebase/firestore-utils';
import { AppError, compositionIssueLabel } from '../i18n/fr';
import { SessionService } from '../session/session.service';

import { addAudit, addNotification, diffObjects, refs } from './refs';

export interface Advice {
  id: string;
  text: string;
  evaluatorEmail: string;
  evaluatorName: string;
  evaluationId: string;
  stage: string;
  at?: Date | null;
}

const memberOf = (p: Pick<RosterEntry, 'firstName' | 'lastName' | 'program'>): TeamMember => ({
  firstName: p.firstName,
  lastName: p.lastName,
  program: p.program,
});

const emptySheet = (): ProjectSheet => ({ title: '', need: '', solution: '', moodleUrl: '' });

/**
 * Teams, invitations and evaluator advice.
 *
 * Membership changes always write the team and the roster entries in one batch:
 * the security rules check one against the other (rules 2 and 3).
 */
@Injectable({ providedIn: 'root' })
export class TeamsRepository {
  private readonly db = inject(FIRESTORE);
  private readonly session = inject(SessionService);

  private actor(): string {
    const email = this.session.email();
    if (!email) throw new AppError('Session expirée, reconnectez-vous.');
    return email;
  }

  watch(eid: string, teamId: string): Observable<Team | null> {
    return liveDoc<Team>(refs.team(this.db, eid, teamId));
  }

  /** One-shot read (an invitee may read the team of a pending invitation). */
  async get(eid: string, teamId: string): Promise<Team | null> {
    const snap = await getDoc(refs.team(this.db, eid, teamId));
    return snap.exists() ? fromSnap<Team>(snap) : null;
  }

  watchAll(eid: string): Observable<Team[]> {
    return liveQuery<Team>(refs.teams(this.db, eid));
  }

  watchSupervised(eid: string, email: string): Observable<Team[]> {
    return liveQuery<Team>(query(refs.teams(this.db, eid), where('supervisorEmail', '==', email)));
  }

  watchEvaluated(eid: string, email: string): Observable<Team[]> {
    return liveQuery<Team>(query(refs.teams(this.db, eid), where('evaluatorEmails', 'array-contains', email)));
  }

  // ── Student actions (registration period) ────────────────────────────────

  private addMemberOps(batch: WriteBatch, eid: string, team: Pick<Team, 'id'>, person: RosterEntry): void {
    const updates: unknown[] = [new FieldPath('members', person.email), memberOf(person)];
    if (person.program) updates.push(new FieldPath('programCounts', person.program), increment(1));
    batch.update(
      refs.team(this.db, eid, team.id),
      'memberEmails',
      arrayUnion(person.email),
      ...updates,
      'updatedAt',
      serverTimestamp(),
    );
    batch.update(refs.person(this.db, eid, person.email), { teamId: team.id, updatedAt: serverTimestamp() });
  }

  private removeMemberOps(batch: WriteBatch, eid: string, team: Team, email: string): void {
    const program = team.members[email]?.program ?? null;
    const updates: unknown[] = [new FieldPath('members', email), deleteField()];
    if (program) {
      updates.push(
        new FieldPath('programCounts', program),
        (team.programCounts[program] ?? 0) <= 1 ? deleteField() : increment(-1),
      );
    }
    batch.update(
      refs.team(this.db, eid, team.id),
      'memberEmails',
      arrayRemove(email),
      ...updates,
      'updatedAt',
      serverTimestamp(),
    );
    batch.update(refs.person(this.db, eid, email), { teamId: null, updatedAt: serverTimestamp() });
  }

  private ensureCanJoin(edition: Edition, team: Pick<Team, 'members'>, program: string | null): void {
    const check = canJoin(Object.values(team.members), program, edition.teamRules);
    if (!check.ok && edition.teamRules.enforcement === 'block') throw new AppError(compositionIssueLabel(check.issue));
  }

  async createTeam(eid: string, edition: Edition, name: string, me: RosterEntry): Promise<string> {
    if (me.teamId) throw new AppError('Vous faites déjà partie d’une équipe.');
    if (!me.program) throw new AppError('Votre formation n’est pas renseignée : contactez le coordinateur.');
    this.ensureCanJoin(edition, { members: {} }, me.program);
    const ref = doc(refs.teams(this.db, eid));
    const batch = writeBatch(this.db);
    batch.set(ref, {
      name: name.trim(),
      memberEmails: [me.email],
      members: { [me.email]: memberOf(me) },
      programCounts: { [me.program]: 1 },
      createdByEmail: me.email,
      supervisorEmail: null,
      supervisorName: null,
      evaluatorEmails: [],
      sheet: emptySheet(),
      depositStatus: null,
      finalist: false,
      prizeRank: null,
      autoAssigned: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(refs.person(this.db, eid, me.email), { teamId: ref.id, updatedAt: serverTimestamp() });
    await batch.commit();
    return ref.id;
  }

  async rename(eid: string, teamId: string, name: string): Promise<void> {
    await updateDoc(refs.team(this.db, eid, teamId), { name: name.trim(), updatedAt: serverTimestamp() });
  }

  async saveSheet(eid: string, teamId: string, sheet: ProjectSheet): Promise<void> {
    await updateDoc(refs.team(this.db, eid, teamId), {
      sheet: {
        title: sheet.title.trim(),
        need: sheet.need.trim(),
        solution: sheet.solution.trim(),
        moodleUrl: sheet.moodleUrl.trim(),
        updatedAt: serverTimestamp(),
        updatedByEmail: this.actor(),
      },
      updatedAt: serverTimestamp(),
    });
  }

  watchTeamInvitations(eid: string, teamId: string): Observable<Invitation[]> {
    return liveQuery<Invitation>(query(refs.invitations(this.db, eid), where('teamId', '==', teamId)));
  }

  watchMyInvitations(eid: string, email: string): Observable<Invitation[]> {
    return liveQuery<Invitation>(query(refs.invitations(this.db, eid), where('toEmail', '==', email)));
  }

  watchAllInvitations(eid: string): Observable<Invitation[]> {
    return liveQuery<Invitation>(refs.invitations(this.db, eid));
  }

  async invite(eid: string, edition: Edition, team: Team, toEmailRaw: string, me: RosterEntry): Promise<void> {
    const toEmail = normalizeEmail(toEmailRaw);
    if (toEmail === me.email) throw new AppError('Vous ne pouvez pas vous inviter vous-même.');
    if (team.memberEmails.includes(toEmail)) throw new AppError('Cette personne fait déjà partie de l’équipe.');
    if (team.memberEmails.length >= edition.teamRules.maxSize && edition.teamRules.enforcement === 'block') {
      throw new AppError('L’équipe est complète.');
    }
    const batch = writeBatch(this.db);
    batch.set(refs.invitation(this.db, eid, invitationId(team.id, toEmail)), {
      teamId: team.id,
      teamName: team.name,
      toEmail,
      fromEmail: me.email,
      fromName: fullName(me),
      status: 'pending',
      createdAt: serverTimestamp(),
      respondedAt: null,
    });
    addNotification(this.db, batch, eid, me.email, {
      toEmails: [toEmail],
      title: 'Invitation à rejoindre une équipe',
      body: `${fullName(me)} vous invite à rejoindre l’équipe « ${team.name} ».`,
      kind: 'team',
      link: '/app/team',
      teamId: team.id,
    });
    try {
      await batch.commit();
    } catch (err) {
      // The rules accept only active students of the edition (students cannot read the roster).
      if ((err as { code?: string }).code === 'permission-denied') {
        throw new AppError(
          'Invitation impossible : cette adresse n’est pas celle d’un étudiant du Challenge, ou les inscriptions sont closes.',
        );
      }
      throw err;
    }
  }

  async cancelInvitation(eid: string, invitation: Invitation): Promise<void> {
    await updateDoc(refs.invitation(this.db, eid, invitation.id), {
      status: 'cancelled',
      respondedAt: serverTimestamp(),
    });
  }

  async decline(eid: string, invitation: Invitation): Promise<void> {
    await updateDoc(refs.invitation(this.db, eid, invitation.id), {
      status: 'declined',
      respondedAt: serverTimestamp(),
    });
  }

  /**
   * Accepts an invitation: one batch marks it accepted, adds me to the team,
   * sets my roster teamId and declines my other pending invitations.
   */
  async accept(
    eid: string,
    edition: Edition,
    invitation: Invitation,
    team: Team | null,
    me: RosterEntry,
    otherPending: readonly Invitation[],
  ): Promise<void> {
    if (me.teamId) throw new AppError('Quittez d’abord votre équipe actuelle.');
    if (!team) throw new AppError('Cette équipe n’existe plus.');
    this.ensureCanJoin(edition, team, me.program);
    if (team.memberEmails.length >= edition.teamRules.maxSize) throw new AppError('L’équipe est complète.');
    const batch = writeBatch(this.db);
    batch.update(refs.invitation(this.db, eid, invitation.id), { status: 'accepted', respondedAt: serverTimestamp() });
    this.addMemberOps(batch, eid, team, me);
    for (const other of otherPending) {
      if (other.id !== invitation.id && other.status === 'pending') {
        batch.update(refs.invitation(this.db, eid, other.id), { status: 'declined', respondedAt: serverTimestamp() });
      }
    }
    addNotification(this.db, batch, eid, me.email, {
      toEmails: team.memberEmails,
      title: 'Nouveau membre',
      body: `${fullName(me)} a rejoint l’équipe « ${team.name} ».`,
      kind: 'team',
      link: '/app/team',
      teamId: team.id,
    });
    await batch.commit();
  }

  /** Leaves the team; the last member deletes it (pending invitations are cancelled). */
  async leave(eid: string, team: Team, me: RosterEntry, teamInvitations: readonly Invitation[]): Promise<void> {
    const batch = writeBatch(this.db);
    if (team.memberEmails.length <= 1) {
      for (const inv of teamInvitations.filter((i) => i.status === 'pending')) {
        batch.update(refs.invitation(this.db, eid, inv.id), { status: 'cancelled', respondedAt: serverTimestamp() });
      }
      batch.delete(refs.team(this.db, eid, team.id));
      batch.update(refs.person(this.db, eid, me.email), { teamId: null, updatedAt: serverTimestamp() });
    } else {
      this.removeMemberOps(batch, eid, team, me.email);
      addNotification(this.db, batch, eid, me.email, {
        toEmails: team.memberEmails,
        title: 'Départ d’un membre',
        body: `${fullName(me)} a quitté l’équipe « ${team.name} ».`,
        kind: 'team',
        link: '/app/team',
        teamId: team.id,
      });
    }
    await batch.commit();
  }

  // ── Staff actions (any time; audited) ────────────────────────────────────

  async createEmpty(eid: string, name: string): Promise<string> {
    const ref = doc(refs.teams(this.db, eid));
    const batch = writeBatch(this.db);
    batch.set(ref, {
      name: name.trim(),
      memberEmails: [],
      members: {},
      programCounts: {},
      createdByEmail: this.actor(),
      supervisorEmail: null,
      supervisorName: null,
      evaluatorEmails: [],
      sheet: emptySheet(),
      depositStatus: null,
      finalist: false,
      prizeRank: null,
      autoAssigned: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    addAudit(this.db, batch, eid, this.actor(), { action: 'team.create', path: ref.path, after: { name } });
    await batch.commit();
    return ref.id;
  }

  /** Staff edit of team fields (name, supervisor, deposit status, finalist, prize, sheet). */
  async update(
    eid: string,
    team: Team,
    changes: Partial<
      Pick<Team, 'name' | 'supervisorEmail' | 'supervisorName' | 'depositStatus' | 'finalist' | 'prizeRank' | 'sheet'>
    >,
    reason?: string,
  ): Promise<void> {
    const before: Record<string, unknown> = {};
    for (const key of Object.keys(changes)) before[key] = (team as unknown as Record<string, unknown>)[key];
    const diff = diffObjects(before, changes as Record<string, unknown>);
    if (Object.keys(diff.after).length === 0) return;
    const batch = writeBatch(this.db);
    batch.update(refs.team(this.db, eid, team.id), { ...changes, updatedAt: serverTimestamp() });
    addAudit(this.db, batch, eid, this.actor(), {
      action: 'team.update',
      path: `editions/${eid}/teams/${team.id}`,
      ...diff,
      reason,
    });
    if ('supervisorEmail' in changes && changes.supervisorEmail) {
      addNotification(this.db, batch, eid, this.actor(), {
        toEmails: [...team.memberEmails, changes.supervisorEmail],
        title: 'Encadrant affecté',
        body: `${changes.supervisorName ?? changes.supervisorEmail} encadre l’équipe « ${team.name} ».`,
        kind: 'team',
        link: '/app/team',
      });
    }
    await batch.commit();
  }

  /**
   * Pending invitations addressed to these people. Once staff place someone in a
   * team, those invitations can no longer be accepted: they are cancelled in the
   * same batch, so the student and the dashboard no longer show them.
   */
  private async pendingInvitationsTo(eid: string, emails: readonly string[]): Promise<DocumentReference[]> {
    const refsOut: DocumentReference[] = [];
    for (let i = 0; i < emails.length; i += 30) {
      const snap = await getDocs(
        query(
          refs.invitations(this.db, eid),
          where('toEmail', 'in', emails.slice(i, i + 30)),
          where('status', '==', 'pending'),
        ),
      );
      refsOut.push(...snap.docs.map((d) => d.ref));
    }
    return refsOut;
  }

  /** Adds (or moves) a person into a team, removing them from their previous team. */
  async addMember(eid: string, team: Team, person: RosterEntry, previous: Team | null): Promise<void> {
    if (team.memberEmails.includes(person.email)) return;
    const stale = await this.pendingInvitationsTo(eid, [person.email]);
    const batch = writeBatch(this.db);
    if (previous && previous.id !== team.id) this.removeMemberOps(batch, eid, previous, person.email);
    this.addMemberOps(batch, eid, team, person);
    for (const ref of stale) batch.update(ref, { status: 'cancelled', respondedAt: serverTimestamp() });
    addAudit(this.db, batch, eid, this.actor(), {
      action: previous ? 'team.member.move' : 'team.member.add',
      path: `editions/${eid}/teams/${team.id}`,
      before: { email: person.email, teamId: previous?.id ?? null },
      after: { email: person.email, teamId: team.id },
    });
    addNotification(this.db, batch, eid, this.actor(), {
      toEmails: [person.email],
      title: 'Affectation d’équipe',
      body: `Vous faites maintenant partie de l’équipe « ${team.name} ».`,
      kind: 'team',
      link: '/app/team',
    });
    await batch.commit();
  }

  async removeMember(eid: string, team: Team, email: string): Promise<void> {
    const batch = writeBatch(this.db);
    this.removeMemberOps(batch, eid, team, email);
    addAudit(this.db, batch, eid, this.actor(), {
      action: 'team.member.remove',
      path: `editions/${eid}/teams/${team.id}`,
      before: { email, teamId: team.id },
      after: { email, teamId: null },
    });
    await batch.commit();
  }

  async deleteTeam(eid: string, team: Team): Promise<void> {
    const pending = await getDocs(
      query(refs.invitations(this.db, eid), where('teamId', '==', team.id), where('status', '==', 'pending')),
    );
    const batch = writeBatch(this.db);
    for (const email of team.memberEmails) {
      batch.update(refs.person(this.db, eid, email), { teamId: null, updatedAt: serverTimestamp() });
    }
    for (const inv of pending.docs) batch.update(inv.ref, { status: 'cancelled', respondedAt: serverTimestamp() });
    batch.delete(refs.team(this.db, eid, team.id));
    addAudit(this.db, batch, eid, this.actor(), {
      action: 'team.delete',
      path: `editions/${eid}/teams/${team.id}`,
      before: { name: team.name, memberEmails: team.memberEmails },
    });
    await batch.commit();
  }

  /** Writes a previewed auto-assignment plan: new teams, additions, roster team ids. */
  async applyAutoAssignment(
    eid: string,
    plan: AutoAssignPlan,
    roster: ReadonlyMap<string, RosterEntry>,
  ): Promise<void> {
    const actor = this.actor();
    const ops: ((b: WriteBatch) => void)[] = [];
    for (const planned of plan.teams) {
      if (planned.added.length === 0) continue;
      if (planned.isNew) {
        const ref = doc(refs.teams(this.db, eid));
        const members: Record<string, TeamMember> = {};
        const programCounts: Record<string, number> = {};
        for (const m of planned.members) {
          members[m.email] = memberOf(m);
          if (m.program) programCounts[m.program] = (programCounts[m.program] ?? 0) + 1;
        }
        ops.push((b) =>
          b.set(ref, {
            name: planned.name,
            memberEmails: planned.members.map((m) => m.email),
            members,
            programCounts,
            createdByEmail: actor,
            supervisorEmail: null,
            supervisorName: null,
            evaluatorEmails: [],
            sheet: emptySheet(),
            depositStatus: null,
            finalist: false,
            prizeRank: null,
            autoAssigned: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
        for (const m of planned.members) {
          ops.push((b) =>
            b.update(refs.person(this.db, eid, m.email), { teamId: ref.id, updatedAt: serverTimestamp() }),
          );
        }
      } else {
        for (const m of planned.added) {
          const person = roster.get(m.email);
          if (person) ops.push((b) => this.addMemberOps(b, eid, { id: planned.id }, person));
        }
      }
    }
    const notified = plan.assignments.map((a) => a.email);
    for (const ref of await this.pendingInvitationsTo(eid, notified)) {
      ops.push((b) => b.update(ref, { status: 'cancelled', respondedAt: serverTimestamp() }));
    }
    ops.push((b) =>
      addAudit(this.db, b, eid, actor, {
        action: 'team.autoAssign',
        path: `editions/${eid}/teams`,
        after: { placed: plan.stats.placed, newTeams: plan.stats.newTeams, unplaced: plan.unplaced.length },
      }),
    );
    ops.push((b) =>
      addNotification(this.db, b, eid, actor, {
        toEmails: notified,
        title: 'Affectation d’équipe',
        body: 'Vous avez maintenant une équipe pour le Challenge. Consultez l’application.',
        kind: 'team',
        link: '/app/team',
      }),
    );
    // An addition writes two documents (team + roster entry): keep batches well under 500.
    await commitInChunks(this.db, ops, 200);
  }

  // ── Advice (visible to the team) ─────────────────────────────────────────

  watchAdvice(eid: string, teamId: string): Observable<Advice[]> {
    return liveQuery<Advice>(refs.advice(this.db, eid, teamId));
  }

  async addAdvice(eid: string, teamId: string, input: Omit<Advice, 'id' | 'at' | 'evaluatorEmail'>): Promise<void> {
    await setDoc(doc(refs.advice(this.db, eid, teamId)), {
      ...input,
      evaluatorEmail: this.actor(),
      at: serverTimestamp(),
    });
  }

  async deleteAdvice(eid: string, teamId: string, adviceId: string): Promise<void> {
    await deleteDoc(doc(refs.advice(this.db, eid, teamId), adviceId));
  }
}
