/**
 * Fills the local Firebase emulators with a realistic edition.
 *
 *   npm run emulators            (other terminal)
 *   npm run seed                 → mid-challenge: past workshops, attendance, validated evaluations
 *   npm run seed -- --registration → registration open, the challenge starts in a week
 *
 * Everything is derived from one date (the challenge start), so the data stays
 * coherent whenever the script runs. Every account uses the password below.
 * Refuses to run against anything but a `demo-` project on the emulators.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type DocumentReference } from 'firebase-admin/firestore';

import { expectedStudents } from '../src/app/domain/audience';
import { planAutoAssignment, type Candidate } from '../src/app/domain/auto-assignment';
import { defaultEdition } from '../src/app/domain/edition-defaults';
import { attendanceId, invitationId, seededRandom } from '../src/app/domain/ids';
import type {
  AttendanceRecord,
  AttendanceStatus,
  Audience,
  Edition,
  IndividualScore,
  Role,
  RosterEntry,
  ScoreMap,
  Team,
  WorkshopKind,
} from '../src/app/domain/models';

const PROJECT = process.env['GCLOUD_PROJECT'] ?? 'demo-challenge';
const FIRESTORE_HOST = (process.env['FIRESTORE_EMULATOR_HOST'] ??= '127.0.0.1:8080');
const AUTH_HOST = (process.env['FIREBASE_AUTH_EMULATOR_HOST'] ??= '127.0.0.1:9099');
const PASSWORD = 'Challenge2027!';
const EID = 'e2027';
const DOMAIN = 'sesame.com.tn';
const REGISTRATION = process.argv.includes('--registration');

if (!PROJECT.startsWith('demo-')) {
  console.error(`Refus : le projet « ${PROJECT} » n'est pas un projet de démonstration (demo-…).`);
  process.exit(1);
}

initializeApp({ projectId: PROJECT });
const auth = getAuth();
const db = getFirestore();
const random = seededRandom(2027);
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];

// ── Time anchors ───────────────────────────────────────────────────────────

const now = new Date();
const DAY = 86_400_000;
const MIN = 60_000;
const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
/** Day 0 of the challenge week: yesterday (mid-challenge) or in a week (registration). */
const day0 = new Date(startOfToday.getTime() + (REGISTRATION ? 7 : -1) * DAY);
const at = (day: number, hour: number, minute = 0) => new Date(day0.getTime() + day * DAY + (hour * 60 + minute) * MIN);
const isPast = (d: Date) => d.getTime() < now.getTime();

// ── People ─────────────────────────────────────────────────────────────────

const FIRST = [
  'Amine',
  'Yasmine',
  'Mohamed',
  'Nour',
  'Youssef',
  'Sarra',
  'Aziz',
  'Ines',
  'Firas',
  'Mariem',
  'Hamza',
  'Eya',
  'Oussama',
  'Rania',
  'Skander',
  'Lina',
  'Wassim',
  'Chaima',
  'Bilel',
  'Salma',
  'Karim',
  'Emna',
  'Mehdi',
  'Asma',
  'Ghassen',
  'Rim',
  'Anis',
  'Hiba',
  'Ahmed',
  'Malek',
];
const LAST = [
  'Ben Salah',
  'Trabelsi',
  'Jebali',
  'Gharbi',
  'Mansouri',
  'Ayari',
  'Bouazizi',
  'Hammami',
  'Chaabane',
  'Ferchichi',
  'Khelifi',
  'Mejri',
  'Ben Ali',
  'Dridi',
  'Saidi',
  'Zouari',
  'Baccar',
  'Kallel',
  'Sfaxi',
  'Masmoudi',
];

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
const usedEmails = new Set<string>();
function emailFor(first: string, last: string): string {
  const base = `${slug(first)}.${slug(last)}`;
  let email = `${base}@${DOMAIN}`;
  for (let n = 2; usedEmails.has(email); n++) email = `${base}${n}@${DOMAIN}`;
  usedEmails.add(email);
  return email;
}

interface Person {
  email: string;
  firstName: string;
  lastName: string;
  program: string | null;
  roles: Role[];
  /** Account created (and linked) in the Auth emulator. */
  activated: boolean;
}

const ADMIN = { email: `admin@${DOMAIN}`, firstName: 'Admin', lastName: 'Challenge' };
const staffPerson = (email: string, firstName: string, lastName: string, roles: Role[]): Person => {
  usedEmails.add(email);
  return { email, firstName, lastName, program: null, roles, activated: true };
};
const staff: Person[] = [
  staffPerson(`coordination@${DOMAIN}`, 'Leila', 'Coordinatrice', ['coordinator']),
  staffPerson(`encadrant1@${DOMAIN}`, 'Sami', 'Haddad', ['supervisor']),
  staffPerson(`encadrant2@${DOMAIN}`, 'Olfa', 'Riahi', ['supervisor']),
  staffPerson(`encadrant3@${DOMAIN}`, 'Nabil', 'Kefi', ['supervisor', 'evaluator']),
  staffPerson(`jury1@${DOMAIN}`, 'Hela', 'Brahmi', ['evaluator']),
  staffPerson(`jury2@${DOMAIN}`, 'Tarek', 'Amri', ['evaluator']),
  staffPerson(`jury3@${DOMAIN}`, 'Faten', 'Guizani', ['evaluator']),
  staffPerson(`expert1@${DOMAIN}`, 'Walid', 'Expert TSP', ['expert']),
  staffPerson(`expert2@${DOMAIN}`, 'Nadia', 'Experte TSP', ['expert']),
];

const students: Person[] = [];
for (const [program, count] of [
  ['ING4', 28],
  ['LM3', 12],
  ['ISIPA', 5],
] as const) {
  for (let i = 0; i < count; i++) {
    const firstName = pick(FIRST);
    const lastName = pick(LAST);
    students.push({
      email: emailFor(firstName, lastName),
      firstName,
      lastName,
      program,
      roles: ['student'],
      activated: random() < 0.8,
    });
  }
}
// Demo accounts with predictable addresses.
students[0] = { ...students[0], email: `etudiant.ing4@${DOMAIN}`, activated: true };
students[28] = { ...students[28], email: `etudiant.lm3@${DOMAIN}`, activated: true };
students[3] = { ...students[3], email: `etudiant.sans.equipe@${DOMAIN}`, activated: true };

// ── Helpers ────────────────────────────────────────────────────────────────

async function resetEmulators(): Promise<void> {
  try {
    await fetch(`http://${FIRESTORE_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, {
      method: 'DELETE',
    });
    await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  } catch {
    console.error(`Émulateurs injoignables (${FIRESTORE_HOST}, ${AUTH_HOST}). Lancez d'abord : npm run emulators`);
    process.exit(1);
  }
}

async function createAccounts(
  people: readonly { email: string; firstName: string; lastName: string }[],
): Promise<Map<string, string>> {
  const uids = new Map<string, string>();
  for (let i = 0; i < people.length; i += 20) {
    await Promise.all(
      people.slice(i, i + 20).map(async (p) => {
        const user = await auth.createUser({
          email: p.email,
          password: PASSWORD,
          emailVerified: true,
          displayName: `${p.firstName} ${p.lastName}`,
        });
        uids.set(p.email, user.uid);
      }),
    );
  }
  return uids;
}

const writer = db.bulkWriter();
const edition = (path: string) => db.doc(`editions/${EID}/${path}`);
const set = (ref: DocumentReference, data: object) => void writer.set(ref, data);
const scores = (ids: readonly string[], low = 9, high = 18, optionalNull?: string): ScoreMap =>
  Object.fromEntries(
    ids.map((id) => [id, id === optionalNull ? null : Math.round((low + random() * (high - low)) * 2) / 2]),
  );

// ── Seed ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  await resetEmulators();

  // Accounts: admin, staff, and the students who "activated" their account.
  const uids = await createAccounts([ADMIN, ...staff, ...students.filter((s) => s.activated)]);

  // Edition
  const base = defaultEdition(2027);
  const settings: Omit<Edition, 'id'> = {
    ...base,
    name: "Challenge d'Entreprendre 2027",
    phase: REGISTRATION ? 'registration' : 'challenge',
    allowedEmailDomains: [DOMAIN],
    dates: {
      registrationOpensAt: new Date(day0.getTime() - (REGISTRATION ? 12 : 21) * DAY),
      registrationDeadline: new Date(day0.getTime() - (REGISTRATION ? 2 : 7) * DAY),
      sheetDeadline: new Date(day0.getTime() - (REGISTRATION ? 1 : 3) * DAY),
      challengeStart: at(0, 8, 30),
      challengeEnd: at(4, 18, 30),
    },
    booking: { ...base.booking, enabled: true, maxActivePerTeam: 2, minLeadMinutes: 60, bufferMinutes: 10 },
  };
  set(db.doc(`admins/${ADMIN.email}`), {
    email: ADMIN.email,
    addedByEmail: 'seed',
    addedAt: FieldValue.serverTimestamp(),
  });
  set(db.doc('config/app'), { activeEditionId: EID, updatedAt: FieldValue.serverTimestamp() });
  set(db.doc(`editions/${EID}`), {
    ...settings,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  // Teams: auto-assignment of most students; six stay without a team.
  const withoutTeam = new Set(
    [students[3], students[4], students[5], students[6], students[29], students[30]].map((s) => s.email),
  );
  const candidates: Candidate[] = students
    .filter((s) => !withoutTeam.has(s.email))
    .map((s) => ({ email: s.email, firstName: s.firstName, lastName: s.lastName, program: s.program }));
  const plan = planAutoAssignment([], candidates, settings.teamRules, {
    createTeams: true,
    forcePlacement: false,
    newTeamPrefix: 'Équipe',
    seed: 7,
  });

  const PROJECTS = [
    [
      'AgriSense',
      'Irrigation intelligente',
      'Les agriculteurs gaspillent 40 % de l’eau',
      'Capteurs d’humidité et application d’arrosage',
    ],
    [
      'EduBot',
      'Tuteur conversationnel',
      'Les lycéens manquent d’aide le soir',
      'Assistant de révision en arabe et en français',
    ],
    [
      'GreenLoop',
      'Consigne des emballages',
      'Les bouteilles finissent dans la nature',
      'Bornes de consigne connectées et récompenses',
    ],
    [
      'MediTrack',
      'Suivi des traitements',
      'Les patients chroniques oublient leurs prises',
      'Pilulier connecté et rappels',
    ],
    ['FinUp', 'Micro-épargne étudiante', 'Les étudiants n’épargnent pas', 'Arrondi automatique des achats'],
    [
      'Souk Digital',
      'Vitrine des artisans',
      'Les artisans vendent peu en ligne',
      'Place de marché avec livraison locale',
    ],
    ['WaterWise', 'Détection de fuites', 'Les fuites coûtent cher aux immeubles', 'Compteurs intelligents et alertes'],
    ['TalentBridge', 'Stages en PME', 'Les PME recrutent mal leurs stagiaires', 'Plateforme de mise en relation'],
  ];
  const supervisors = staff.filter((s) => s.roles.includes('supervisor'));
  const statuses = settings.depositStatuses.map((s) => s.id);
  const teams: Team[] = plan.teams.map((planned, i) => {
    const [name, title, need, solution] = PROJECTS[i % PROJECTS.length];
    const members = Object.fromEntries(
      planned.members.map((m) => [m.email, { firstName: m.firstName, lastName: m.lastName, program: m.program }]),
    );
    const programCounts: Record<string, number> = {};
    for (const m of planned.members) if (m.program) programCounts[m.program] = (programCounts[m.program] ?? 0) + 1;
    const supervisor = i < plan.teams.length - 1 ? supervisors[i % supervisors.length] : null;
    const withSheet = i % 4 !== 3;
    return {
      id: `team-${i + 1}`,
      name: planned.members[0]?.program === 'ISIPA' ? 'ISIPA Lab' : name,
      memberEmails: planned.members.map((m) => m.email),
      members,
      programCounts,
      createdByEmail: planned.members[0].email,
      supervisorEmail: supervisor?.email ?? null,
      supervisorName: supervisor ? `${supervisor.firstName} ${supervisor.lastName}` : null,
      evaluatorEmails: [],
      sheet: withSheet
        ? { title, need, solution, moodleUrl: `https://moodle.${DOMAIN}/course/view.php?id=${100 + i}` }
        : { title: '', need: '', solution: '', moodleUrl: '' },
      depositStatus: REGISTRATION ? null : pick(statuses),
      finalist: false,
      prizeRank: null,
      autoAssigned: false,
    };
  });
  const teamOf = new Map(teams.flatMap((t) => t.memberEmails.map((e) => [e, t.id] as const)));

  // Roster
  const roster: RosterEntry[] = [...staff, ...students].map((p) => ({
    email: p.email,
    firstName: p.firstName,
    lastName: p.lastName,
    program: p.program,
    roles: p.roles,
    uid: uids.get(p.email) ?? null,
    teamId: teamOf.get(p.email) ?? null,
    active: true,
  }));
  for (const p of roster) {
    set(edition(`roster/${p.email}`), {
      ...p,
      ...(p.uid ? { linkedAt: FieldValue.serverTimestamp() } : {}),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  // Pending invitations towards students without a team.
  for (const [team, to] of [
    [teams[0], students[3]],
    [teams[1], students[29]],
  ] as const) {
    const from = roster.find((p) => p.email === team.memberEmails[0])!;
    set(edition(`invitations/${invitationId(team.id, to.email)}`), {
      teamId: team.id,
      teamName: team.name,
      toEmail: to.email,
      fromEmail: from.email,
      fromName: `${from.firstName} ${from.lastName}`,
      status: 'pending',
      createdAt: FieldValue.serverTimestamp(),
      respondedAt: null,
    });
  }

  // Workshops (+ attendance sheets for the past ones)
  const audience = (type: Audience['type'], programs: string[] = []): Audience => ({ type, programs, teamIds: [] });
  const workshops: {
    id: string;
    title: string;
    kind: WorkshopKind;
    start: Date;
    end: Date;
    room: string;
    audience: Audience;
    trackAttendance: boolean;
    description: string;
  }[] = [
    {
      id: 'w-kickoff',
      title: 'Lancement du Challenge',
      kind: 'event',
      start: at(0, 9),
      end: at(0, 10, 30),
      room: 'Amphi A',
      audience: audience('all'),
      trackAttendance: true,
      description: 'Présentation du déroulement, des règles et des prix.',
    },
    {
      id: 'w-bmc',
      title: 'Atelier Business Model Canvas',
      kind: 'workshop',
      start: at(0, 14),
      end: at(0, 16),
      room: 'Salle B12',
      audience: audience('programs', ['ING4', 'LM3']),
      trackAttendance: true,
      description: 'Construire le modèle économique du projet.',
    },
    {
      id: 'w-market',
      title: 'Atelier Étude de marché',
      kind: 'workshop',
      start: at(1, 10),
      end: at(1, 12),
      room: 'Salle B14',
      audience: audience('programs', ['LM3']),
      trackAttendance: true,
      description: 'Taille de marché, concurrents, personas.',
    },
    {
      id: 'w-pitch',
      title: 'Atelier Pitch',
      kind: 'pitch',
      start: at(2, 14),
      end: at(2, 16),
      room: 'Amphi A',
      audience: audience('all'),
      trackAttendance: true,
      description: 'Structurer et répéter un pitch de 5 minutes.',
    },
    {
      id: 'w-briefing',
      title: 'Briefing des jurys',
      kind: 'other',
      start: at(3, 8, 15),
      end: at(3, 8, 50),
      room: 'Salle du conseil',
      audience: audience('staff'),
      trackAttendance: false,
      description: 'Grille d’évaluation et organisation des mini-jurys.',
    },
    {
      id: 'w-jury',
      title: 'Mini-jurys',
      kind: 'jury',
      start: at(3, 9),
      end: at(3, 17),
      room: 'Bloc C',
      audience: audience('all'),
      trackAttendance: false,
      description: 'Passage des équipes selon le planning affiché.',
    },
    {
      id: 'w-closing',
      title: 'Cérémonie de clôture et remise des prix',
      kind: 'event',
      start: at(4, 17),
      end: at(4, 18, 30),
      room: 'Amphi A',
      audience: audience('all'),
      trackAttendance: true,
      description: '',
    },
  ];
  const ATTENDANCE: AttendanceStatus[] = [
    'present',
    'present',
    'present',
    'present',
    'present',
    'present',
    'late',
    'absent',
    'excused',
  ];
  for (const w of workshops) {
    const { id: workshopId, ...workshopData } = w;
    set(edition(`workshops/${workshopId}`), {
      ...workshopData,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (w.trackAttendance && isPast(w.end)) {
      const records: Record<string, AttendanceRecord> = {};
      for (const p of expectedStudents(w.audience, roster))
        records[p.email] = { status: pick(ATTENDANCE), teamId: p.teamId };
      set(edition(`attendance/${attendanceId('workshop', w.id)}`), {
        activityType: 'workshop',
        activityId: w.id,
        title: w.title,
        start: w.start,
        records,
        updatedByEmail: staff[0].email,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  }

  // Expert slots: three per morning on days 0–2; a few booked.
  const experts = staff.filter((s) => s.roles.includes('expert'));
  let booked = 0;
  for (const expert of experts) {
    for (const day of [0, 1, 2]) {
      for (const hour of [9, 10, 11]) {
        const id = `slot-${slug(expert.lastName)}-${day}-${hour}`;
        const start = at(day, hour);
        const end = at(day, hour, 50);
        const team =
          booked < teams.length - 2 && (day + hour + experts.indexOf(expert)) % 2 === 0 ? teams[booked] : null;
        set(edition(`slots/${id}`), {
          expertEmail: expert.email,
          expertName: `${expert.firstName} ${expert.lastName}`,
          start,
          end,
          location: `Bureau TSP ${experts.indexOf(expert) + 1}`,
          booked: !!team,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        if (!team) continue;
        booked += 1;
        set(edition(`bookings/${id}`), {
          slotId: id,
          teamId: team.id,
          teamName: team.name,
          teamEmails: team.memberEmails,
          bookedByEmail: team.memberEmails[0],
          expertEmail: expert.email,
          start,
          end,
          location: `Bureau TSP ${experts.indexOf(expert) + 1}`,
          topic: pick(['Business model', 'Prix et coûts', 'Protection de l’idée', 'Statut juridique', '']),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        if (isPast(end) && booked % 2 === 1) {
          set(edition(`attendance/${attendanceId('booking', id)}`), {
            activityType: 'booking',
            activityId: id,
            title: `Rendez-vous expert — ${team.name}`,
            start,
            records: Object.fromEntries(
              team.memberEmails.map((e) => [e, { status: pick(ATTENDANCE), teamId: team.id }]),
            ),
            updatedByEmail: staff[0].email,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
    }
  }

  // Evaluations: week (one evaluator) at the end of day 0, so they are always past in the
  // mid-challenge seed; mini-jury (two evaluators) on day 3. Those already past are validated
  // with scores, except one left "in progress" (overdue alert).
  const evaluators = staff.filter((s) => s.roles.includes('evaluator'));
  const g = settings.grading;
  const groupIds = g.groupCriteria.map((c) => c.id);
  const individualIds = g.individualCriteria.map((c) => c.id);
  const evaluatorsOf = new Map<string, Set<string>>();
  let n = 0;
  for (const [ti, team] of teams.entries()) {
    const stages = [
      {
        stage: 'week' as const,
        when: at(0, 16, 30 + ti * 15),
        room: 'Salle C1',
        jurors: [evaluators[ti % evaluators.length]],
      },
      {
        stage: 'jury' as const,
        when: at(3, 9, ti * 25),
        room: 'Bloc C',
        jurors: [evaluators[ti % evaluators.length], evaluators[(ti + 1) % evaluators.length]],
      },
    ];
    for (const s of stages) {
      for (const juror of s.jurors) {
        n += 1;
        const done = isPast(new Date(s.when.getTime() + 20 * MIN));
        const leftInProgress = done && n % 7 === 0;
        const teamAbsent = done && !leftInProgress && ti === teams.length - 1 && s.stage === 'week';
        const individualScores: Record<string, IndividualScore> = {};
        if (done && !teamAbsent) {
          for (const email of team.memberEmails) {
            const absent = random() < 0.05;
            individualScores[email] = { absent, criteria: absent ? {} : scores(individualIds, 10, 19) };
          }
        }
        set(db.collection(`editions/${EID}/evaluations`).doc(), {
          stage: s.stage,
          teamId: team.id,
          teamName: team.name,
          evaluatorEmail: juror.email,
          evaluatorName: `${juror.firstName} ${juror.lastName}`,
          status: !done ? 'todo' : leftInProgress ? 'in_progress' : teamAbsent ? 'team_absent' : 'done',
          locked: done && !leftInProgress,
          groupScores: done && !teamAbsent ? scores(groupIds, 9, 18, ti % 3 === 0 ? 'compliance' : undefined) : {},
          individualScores,
          members: team.members,
          scheduledAt: s.when,
          room: s.room,
          validatedAt: done && !leftInProgress ? new Date(s.when.getTime() + 25 * MIN) : null,
          revision: 0,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        evaluatorsOf.set(team.id, (evaluatorsOf.get(team.id) ?? new Set()).add(juror.email));
      }
    }
  }
  for (const team of teams) {
    const { id, ...data } = team;
    set(edition(`teams/${id}`), {
      ...data,
      evaluatorEmails: [...(evaluatorsOf.get(id) ?? [])],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  // A welcome message in everyone's inbox.
  set(db.collection('notificationQueue').doc(), {
    editionId: EID,
    toEmails: roster.map((p) => p.email),
    title: 'Bienvenue dans l’application du Challenge',
    body: 'Retrouvez ici votre équipe, le planning des ateliers et vos rendez-vous avec les experts.',
    kind: 'broadcast',
    link: '/app/home',
    createdByEmail: staff[0].email,
    channels: ['push'],
    createdAt: FieldValue.serverTimestamp(),
    sentAt: null,
  });

  await writer.close();

  const demo = (label: string, email: string) => console.log(`  ${label.padEnd(24)} ${email}`);
  console.log(
    `\n✓ Édition ${EID} (${REGISTRATION ? 'inscriptions ouvertes' : 'semaine du Challenge'}) : ${roster.length} personnes, ${teams.length} équipes, ${workshops.length} ateliers, ${booked} rendez-vous, ${n} évaluations.`,
  );
  console.log(`\nComptes (mot de passe : ${PASSWORD}) :`);
  demo('Administrateur', ADMIN.email);
  demo('Coordination', staff[0].email);
  demo('Encadrant', staff[1].email);
  demo('Évaluateur', evaluators[1].email);
  demo('Expert TSP', experts[0].email);
  demo('Étudiant ING4 (équipe)', students[0].email);
  demo('Étudiant LM3 (équipe)', students[28].email);
  demo('Étudiant sans équipe', students[3].email);
  console.log('\nUI des émulateurs : http://127.0.0.1:4000 · application : npm start\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
