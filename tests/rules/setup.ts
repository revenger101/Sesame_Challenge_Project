import {
  initializeTestEnvironment,
  type RulesTestContext,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, type Firestore } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { defaultEdition } from '../../src/app/domain/edition-defaults';

export const EID = 'e2027';
export const ARCHIVED = 'e2026';

export const ADMIN = 'admin@sesame.com.tn';
export const COORD = 'coord@sesame.com.tn';
export const SUP = 'sup@sesame.com.tn';
export const EVAL = 'eval@sesame.com.tn';
export const EVAL2 = 'eval2@sesame.com.tn';
export const EXPERT = 'expert@tsp.fr';
export const S1 = 's1@sesame.com.tn'; // ING4, team t1
export const S2 = 's2@sesame.com.tn'; // LM3, team t1
export const S3 = 's3@sesame.com.tn'; // ING4, no team
export const S4 = 's4@sesame.com.tn'; // LM3, no team
export const S5 = 's5@sesame.com.tn'; // ING4, team t2
export const ISIPA = 'isipa@sesame.com.tn';
export const OUTSIDER = 'outsider@gmail.com';

/** First names of the roster entries: a member entry in a team must carry the same name. */
export const FIRST_NAMES: Record<string, string> = {
  [COORD]: 'Coord',
  [SUP]: 'Sup',
  [EVAL]: 'Eval',
  [EVAL2]: 'Eval2',
  [EXPERT]: 'Expert',
  [S1]: 'S1',
  [S2]: 'S2',
  [S3]: 'S3',
  [S4]: 'S4',
  [S5]: 'S5',
  [ISIPA]: 'Isipa',
};

/** A team member entry, as the app writes it from the roster. */
export const memberEntry = (email: string, program: string | null): Record<string, unknown> => ({
  firstName: FIRST_NAMES[email] ?? 'X',
  lastName: 'Test',
  program,
});

const DAY = 86_400_000;
export const past = (days = 1): Date => new Date(Date.now() - days * DAY);
export const future = (days = 1): Date => new Date(Date.now() + days * DAY);

let env: RulesTestEnvironment;

export async function setupEnv(): Promise<RulesTestEnvironment> {
  env = await initializeTestEnvironment({
    projectId: 'demo-challenge-rules',
    firestore: {
      rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
  return env;
}

export function testEnv(): RulesTestEnvironment {
  return env;
}

/** A signed-in user with a verified email (uid derived from the email). */
export function as(email: string, verified = true): Firestore {
  const ctx: RulesTestContext = env.authenticatedContext(`uid-${email}`, { email, email_verified: verified });
  return ctx.firestore() as unknown as Firestore;
}

export function anonymous(): Firestore {
  return env.unauthenticatedContext().firestore() as unknown as Firestore;
}

export function uidOf(email: string): string {
  return `uid-${email}`;
}

const person = (
  email: string,
  firstName: string,
  program: string | null,
  roles: string[],
  teamId: string | null = null,
) => ({
  email,
  firstName,
  lastName: 'Test',
  program,
  roles,
  uid: null,
  teamId,
  active: true,
});

export const teamDoc = (
  id: string,
  members: Record<string, { program: string }>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => {
  const programCounts: Record<string, number> = {};
  for (const m of Object.values(members)) programCounts[m.program] = (programCounts[m.program] ?? 0) + 1;
  return {
    name: `Team ${id}`,
    memberEmails: Object.keys(members),
    members: Object.fromEntries(Object.entries(members).map(([e, m]) => [e, memberEntry(e, m.program)])),
    programCounts,
    createdByEmail: Object.keys(members)[0],
    supervisorEmail: null,
    supervisorName: null,
    evaluatorEmails: [],
    sheet: { title: '', need: '', solution: '', moodleUrl: '' },
    depositStatus: null,
    finalist: false,
    prizeRank: null,
    autoAssigned: false,
    ...extra,
  };
};

export interface SeedOptions {
  phase?: string;
  deadline?: Date | null;
  enforcement?: 'block' | 'flag';
  bookingEnabled?: boolean;
}

/** Resets the emulator and writes a small edition with rules disabled. */
export async function seed(options: SeedOptions = {}): Promise<void> {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    const base = defaultEdition(2027);
    const edition = {
      ...base,
      phase: options.phase ?? 'registration',
      dates: {
        ...base.dates,
        registrationOpensAt: past(10),
        registrationDeadline: options.deadline === undefined ? future(10) : options.deadline,
      },
      teamRules: { ...base.teamRules, enforcement: options.enforcement ?? 'block' },
      booking: { ...base.booking, enabled: options.bookingEnabled ?? true },
    };
    await setDoc(doc(db, 'admins', ADMIN), { email: ADMIN, addedByEmail: 'console' });
    await setDoc(doc(db, 'config', 'app'), { activeEditionId: EID });
    await setDoc(doc(db, 'editions', EID), edition);
    await setDoc(doc(db, 'editions', ARCHIVED), { ...edition, year: 2026, archived: true });

    const people = [
      person(COORD, 'Coord', null, ['coordinator']),
      person(SUP, 'Sup', null, ['supervisor']),
      person(EVAL, 'Eval', null, ['evaluator']),
      person(EVAL2, 'Eval2', null, ['evaluator']),
      person(EXPERT, 'Expert', null, ['expert']),
      person(S1, 'S1', 'ING4', ['student'], 't1'),
      person(S2, 'S2', 'LM3', ['student'], 't1'),
      person(S3, 'S3', 'ING4', ['student']),
      person(S4, 'S4', 'LM3', ['student']),
      person(S5, 'S5', 'ING4', ['student'], 't2'),
      person(ISIPA, 'Isipa', 'ISIPA', ['student']),
    ];
    for (const eid of [EID, ARCHIVED]) {
      for (const p of people) await setDoc(doc(db, 'editions', eid, 'roster', p.email), p);
    }

    await setDoc(
      doc(db, 'editions', EID, 'teams', 't1'),
      teamDoc(
        't1',
        { [S1]: { program: 'ING4' }, [S2]: { program: 'LM3' } },
        { supervisorEmail: SUP, supervisorName: 'Sup Test', evaluatorEmails: [EVAL] },
      ),
    );
    await setDoc(doc(db, 'editions', EID, 'teams', 't2'), teamDoc('t2', { [S5]: { program: 'ING4' } }));
    await setDoc(
      doc(db, 'editions', ARCHIVED, 'teams', 't1'),
      teamDoc('t1', { [S1]: { program: 'ING4' }, [S2]: { program: 'LM3' } }),
    );

    const slot = (h: number, booked = false) => ({
      expertEmail: EXPERT,
      expertName: 'Expert',
      start: future(2 + h / 24),
      end: future(2 + (h + 1) / 24),
      location: 'B12',
      booked,
    });
    await setDoc(doc(db, 'editions', EID, 'slots', 'slot1'), slot(1));
    await setDoc(doc(db, 'editions', EID, 'slots', 'slot2'), slot(3));
    await setDoc(doc(db, 'editions', EID, 'slots', 'slot3'), slot(5, true));
    const s3 = slot(5, true);
    await setDoc(doc(db, 'editions', EID, 'bookings', 'slot3'), {
      slotId: 'slot3',
      teamId: 't2',
      teamName: 'Team t2',
      teamEmails: [S5],
      bookedByEmail: S5,
      expertEmail: EXPERT,
      start: s3.start,
      end: s3.end,
      location: 'B12',
      topic: '',
    });

    const evaluation = {
      stage: 'week',
      teamId: 't1',
      teamName: 'Team t1',
      evaluatorEmail: EVAL,
      evaluatorName: 'Eval',
      status: 'todo',
      locked: false,
      groupScores: {},
      individualScores: {},
      members: {},
      scheduledAt: null,
      room: '',
      validatedAt: null,
      revision: 0,
    };
    await setDoc(doc(db, 'editions', EID, 'evaluations', 'ev1'), evaluation);
    await setDoc(doc(db, 'editions', EID, 'evaluations', 'ev2'), {
      ...evaluation,
      evaluatorEmail: EVAL2,
      locked: true,
      status: 'done',
    });
    await setDoc(doc(db, 'editions', EID, 'evaluations', 'ev1', 'private', 'notes'), { text: 'interne' });
    await setDoc(doc(db, 'editions', EID, 'results', S1), { email: S1, final: 15 });
    await setDoc(doc(db, 'editions', EID, 'audit', 'a1'), { actorEmail: COORD, action: 'x', at: new Date() });
  });
}
