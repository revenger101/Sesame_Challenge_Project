import { inject, Injectable } from '@angular/core';
import {
  arrayRemove,
  deleteField,
  FieldPath,
  getDocs,
  increment,
  serverTimestamp,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import type { Observable } from 'rxjs';

import { normalizeEmail, type Role, type RosterEntry, type Team } from '../../domain/models';
import type { ImportRow } from '../../domain/roster-import';
import { FIRESTORE } from '../firebase/firebase.providers';
import { commitInChunks, fromSnap, liveQuery } from '../firebase/firestore-utils';
import { AppError } from '../i18n/fr';
import { SessionService } from '../session/session.service';

import { addAudit, refs } from './refs';

export interface PersonInput {
  email: string;
  firstName: string;
  lastName: string;
  program: string | null;
  roles: Role[];
  active: boolean;
}

/** People of an edition (students and staff), keyed by email. */
@Injectable({ providedIn: 'root' })
export class RosterRepository {
  private readonly db = inject(FIRESTORE);
  private readonly session = inject(SessionService);

  private actor(): string {
    const email = this.session.email();
    if (!email) throw new AppError('Session expirée, reconnectez-vous.');
    return email;
  }

  watchAll(eid: string): Observable<RosterEntry[]> {
    return liveQuery<RosterEntry>(refs.roster(this.db, eid));
  }

  /** One-off read (server first), e.g. to copy the staff of a previous edition. */
  async list(eid: string): Promise<RosterEntry[]> {
    const snap = await getDocs(refs.roster(this.db, eid));
    return snap.docs.map((d) => fromSnap<RosterEntry>(d));
  }

  /**
   * Applies a validated import preview: creates new people, updates the others
   * (team and account kept). Teams whose members changed name or program get
   * their member snapshot and program counts recomputed.
   */
  async importRows(
    eid: string,
    rows: readonly ImportRow[],
    existing: ReadonlyMap<string, RosterEntry>,
    teams: readonly Team[] = [],
  ): Promise<{ created: number; updated: number }> {
    const actor = this.actor();
    const ops: ((b: WriteBatch) => void)[] = [];
    let created = 0;
    let updated = 0;
    const changedTeams = new Map<string, Team>();
    const teamById = new Map(teams.map((t) => [t.id, t]));
    for (const row of rows) {
      const before = existing.get(row.email);
      const team = before?.teamId ? teamById.get(before.teamId) : undefined;
      if (!team?.members[row.email] || !row.changes.some((c) => c !== 'roles')) continue;
      const current = changedTeams.get(team.id) ?? { ...team, members: { ...team.members } };
      current.members[row.email] = { firstName: row.firstName, lastName: row.lastName, program: row.program };
      changedTeams.set(team.id, current);
    }
    for (const team of changedTeams.values()) {
      const programCounts: Record<string, number> = {};
      for (const m of Object.values(team.members))
        if (m.program) programCounts[m.program] = (programCounts[m.program] ?? 0) + 1;
      ops.push((b) =>
        b.update(refs.team(this.db, eid, team.id), {
          members: team.members,
          programCounts,
          updatedAt: serverTimestamp(),
        }),
      );
    }
    for (const row of rows) {
      const ref = refs.person(this.db, eid, row.email);
      const before = existing.get(row.email);
      if (!before) {
        created += 1;
        ops.push((b) =>
          b.set(ref, {
            email: row.email,
            firstName: row.firstName,
            lastName: row.lastName,
            program: row.program,
            roles: row.roles,
            uid: null,
            teamId: null,
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
      } else if (row.changes.length > 0) {
        updated += 1;
        ops.push((b) =>
          b.update(ref, {
            firstName: row.firstName,
            lastName: row.lastName,
            program: row.program,
            roles: [...new Set([...before.roles, ...row.roles])],
            updatedAt: serverTimestamp(),
          }),
        );
      }
    }
    ops.push((b) =>
      addAudit(this.db, b, eid, actor, {
        action: 'roster.import',
        path: `editions/${eid}/roster`,
        after: { created, updated },
      }),
    );
    await commitInChunks(this.db, ops);
    return { created, updated };
  }

  /**
   * Creates or updates a person. When the person is in a team, the team's
   * member snapshot (name, program) and program counts are kept in sync in the
   * same batch, so composition checks and security rules stay correct.
   */
  async save(eid: string, input: PersonInput, before: RosterEntry | null, team: Team | null = null): Promise<void> {
    const email = normalizeEmail(input.email);
    const batch = writeBatch(this.db);
    const ref = refs.person(this.db, eid, email);
    const data = {
      email,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      program: input.program || null,
      roles: input.roles,
      active: input.active,
      updatedAt: serverTimestamp(),
    };
    if (before) {
      batch.update(ref, data);
    } else {
      batch.set(ref, { ...data, uid: null, teamId: null, createdAt: serverTimestamp() });
    }
    const member = team?.members[email];
    if (
      team &&
      member &&
      (member.firstName !== data.firstName || member.lastName !== data.lastName || member.program !== data.program)
    ) {
      const counts: unknown[] = [];
      if (member.program !== data.program) {
        if (member.program) {
          counts.push(
            new FieldPath('programCounts', member.program),
            (team.programCounts[member.program] ?? 0) <= 1 ? deleteField() : increment(-1),
          );
        }
        if (data.program) counts.push(new FieldPath('programCounts', data.program), increment(1));
      }
      batch.update(
        refs.team(this.db, eid, team.id),
        new FieldPath('members', email),
        { firstName: data.firstName, lastName: data.lastName, program: data.program },
        ...counts,
        'updatedAt',
        serverTimestamp(),
      );
    }
    const rolesChanged = !before || before.roles.join() !== input.roles.join() || before.active !== input.active;
    if (rolesChanged) {
      addAudit(this.db, batch, eid, this.actor(), {
        action: before ? 'roster.roles' : 'roster.create',
        path: `editions/${eid}/roster/${email}`,
        before: before ? { roles: before.roles, active: before.active } : null,
        after: { roles: input.roles, active: input.active },
      });
    }
    await batch.commit();
  }

  /** Deletes a person; if they belong to a team they are removed from it in the same batch. */
  async remove(eid: string, person: RosterEntry, team: Team | null): Promise<void> {
    const batch = writeBatch(this.db);
    if (team && team.members[person.email]) {
      const program = team.members[person.email].program;
      const counts: unknown[] = program
        ? [
            new FieldPath('programCounts', program),
            (team.programCounts[program] ?? 0) <= 1 ? deleteField() : increment(-1),
          ]
        : [];
      batch.update(
        refs.team(this.db, eid, team.id),
        'memberEmails',
        arrayRemove(person.email),
        new FieldPath('members', person.email),
        deleteField(),
        ...counts,
        'updatedAt',
        serverTimestamp(),
      );
    }
    batch.delete(refs.person(this.db, eid, person.email));
    addAudit(this.db, batch, eid, this.actor(), {
      action: 'roster.delete',
      path: `editions/${eid}/roster/${person.email}`,
      before: { firstName: person.firstName, lastName: person.lastName, roles: person.roles, teamId: person.teamId },
    });
    await batch.commit();
  }
}
