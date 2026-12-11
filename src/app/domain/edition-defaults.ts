import type { Edition, EditionPhase } from './models';

/**
 * Defaults for a new edition, taken from the cahier des charges. Everything here
 * is editable afterwards in the backoffice (Paramètres de l'édition).
 */
export function defaultEdition(year: number): Omit<Edition, 'id'> {
  return {
    name: `Challenge d'Entreprendre ${year}`,
    year,
    phase: 'setup',
    archived: false,
    dates: {
      registrationOpensAt: null,
      registrationDeadline: null,
      sheetDeadline: null,
      challengeStart: null,
      challengeEnd: null,
    },
    programs: [
      { id: 'ING4', label: 'Ingénieurs 4e année' },
      { id: 'LM3', label: 'Licence Management 3e année' },
      { id: 'ISIPA', label: 'ISIPA' },
    ],
    allowedEmailDomains: [],
    teamRules: {
      minSize: 5,
      maxSize: 6,
      composition: {
        ING4: { min: 4, max: 4 },
        LM3: { min: 1, max: 2 },
      },
      isolatedPrograms: ['ISIPA'],
      isolatedTeamSize: { min: 1, max: 6 },
      enforcement: 'flag',
    },
    grading: {
      weights: { week: 0.3, jury: 0.7, individual: 0.4, group: 0.6 },
      groupCriteria: [
        { id: 'need', label: 'Réponse à un besoin', weight: 1, optional: false },
        { id: 'market', label: 'Intérêt du marché', weight: 1, optional: false },
        { id: 'innovation', label: 'Innovation', weight: 1, optional: false },
        { id: 'customers', label: 'Capacité à attirer des clients', weight: 1, optional: false },
        { id: 'barriers', label: "Barrières à l'entrée", weight: 1, optional: false },
        { id: 'compliance', label: 'Conformité réglementaire', weight: 1, optional: true },
        { id: 'cohesion', label: "Cohésion de l'équipe", weight: 1, optional: false },
        { id: 'presentation', label: 'Qualité de la présentation', weight: 1, optional: false },
      ],
      individualCriteria: [
        { id: 'contribution', label: 'Contribution au projet', weight: 1, optional: false },
        { id: 'participation', label: 'Participation aux ateliers', weight: 1, optional: false },
        { id: 'explanation', label: 'Capacité à expliquer sa contribution', weight: 1, optional: false },
      ],
      prizes: [
        { rank: 1, label: '1er prix', bonus: 1.5 },
        { rank: 2, label: '2e prix', bonus: 1 },
        { rank: 3, label: '3e prix', bonus: 0.5 },
      ],
      maxGrade: 20,
      decimals: 2,
      absentPolicy: 'exclude',
      missingWeekPolicy: 'juryOnly',
    },
    booking: {
      enabled: false,
      slotMinutes: 60,
      maxActivePerTeam: null,
      minLeadMinutes: 60,
      bufferMinutes: 0,
    },
    depositStatuses: [
      { id: 'todo', label: 'À déposer', color: 'medium' },
      { id: 'deposited', label: 'Déposé', color: 'success' },
      { id: 'to_check', label: 'À vérifier', color: 'warning' },
      { id: 'rejected', label: 'Non conforme', color: 'danger' },
    ],
    finalistsCount: 5,
    reminderOffsetsMinutes: [1440, 60],
    attendanceAlertThreshold: 0.75,
  };
}

/**
 * Settings of a new edition copied from a previous one: rules, grading and
 * statuses are kept; dates, phase and booking start over.
 */
export function editionFromTemplate(source: Omit<Edition, 'id'>, year: number, name: string): Omit<Edition, 'id'> {
  // `source` may be a full Edition: its id must not be copied into the new document.
  const {
    id: _id,
    createdAt: _c,
    updatedAt: _u,
    ...rest
  } = structuredClone(source) as Omit<Edition, 'id'> & { id?: string };
  const fresh = defaultEdition(year);
  return {
    ...rest,
    name,
    year,
    phase: 'setup',
    archived: false,
    dates: fresh.dates,
    booking: { ...rest.booking, enabled: false },
  };
}

export interface SettingsIssue {
  path: string;
  message: string;
}

const PHASES: readonly EditionPhase[] = ['setup', 'registration', 'teamsLocked', 'challenge', 'grading', 'closed'];

/** Consistency checks run before saving the edition settings. */
export function validateEditionSettings(e: Omit<Edition, 'id'>): SettingsIssue[] {
  const issues: SettingsIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });

  if (!e.name.trim()) add('name', 'Le nom est obligatoire.');
  if (!Number.isInteger(e.year) || e.year < 2000 || e.year > 2100) add('year', 'Année invalide.');
  if (!PHASES.includes(e.phase)) add('phase', 'Phase inconnue.');

  const d = e.dates;
  const before = (a: Date | null, b: Date | null) => !a || !b || a.getTime() < b.getTime();
  if (!before(d.registrationOpensAt, d.registrationDeadline)) {
    add('dates.registrationDeadline', "La date limite d'inscription doit suivre l'ouverture.");
  }
  if (!before(d.challengeStart, d.challengeEnd))
    add('dates.challengeEnd', 'La fin du Challenge doit suivre son début.');
  if (e.phase === 'registration' && !d.registrationDeadline) {
    add('dates.registrationDeadline', 'Une date limite est requise pendant la phase d’inscription.');
  }

  const programIds = e.programs.map((p) => p.id);
  if (programIds.length === 0) add('programs', 'Au moins une formation est requise.');
  if (new Set(programIds).size !== programIds.length) add('programs', 'Identifiants de formation en double.');
  if (programIds.some((id) => !/^[A-Za-z0-9_-]{1,20}$/.test(id))) {
    add('programs', 'Identifiant de formation invalide (lettres, chiffres, - et _).');
  }

  const t = e.teamRules;
  if (t.minSize < 1 || t.minSize > t.maxSize) add('teamRules.minSize', 'Taille d’équipe incohérente (min ≤ max).');
  let minSum = 0;
  let maxSum = 0;
  for (const [program, rule] of Object.entries(t.composition)) {
    if (!programIds.includes(program)) add(`teamRules.composition.${program}`, `Formation ${program} inconnue.`);
    if (rule.min < 0 || rule.min > rule.max)
      add(`teamRules.composition.${program}`, `Bornes incohérentes pour ${program}.`);
    if (t.isolatedPrograms.includes(program))
      add(`teamRules.composition.${program}`, `${program} est aussi une formation isolée.`);
    minSum += rule.min;
    maxSum += rule.max;
  }
  if (minSum > t.maxSize) add('teamRules.maxSize', 'La somme des minimums dépasse la taille maximale.');
  if (maxSum < t.minSize) add('teamRules.minSize', 'La somme des maximums est inférieure à la taille minimale.');
  for (const p of t.isolatedPrograms) {
    if (!programIds.includes(p)) add('teamRules.isolatedPrograms', `Formation ${p} inconnue.`);
  }
  if (t.isolatedTeamSize.min < 1 || t.isolatedTeamSize.min > t.isolatedTeamSize.max) {
    add('teamRules.isolatedTeamSize', 'Taille des équipes isolées incohérente.');
  }

  const g = e.grading;
  const w = g.weights;
  if ([w.week, w.jury, w.individual, w.group].some((x) => !Number.isFinite(x) || x < 0)) {
    add('grading.weights', 'Les pondérations doivent être positives.');
  }
  if (Math.abs(w.week + w.jury - 1) > 1e-9) add('grading.weights', 'Semaine + jury doivent faire 100 %.');
  if (Math.abs(w.individual + w.group - 1) > 1e-9) add('grading.weights', 'Individuel + groupe doivent faire 100 %.');
  for (const [key, list] of [
    ['grading.groupCriteria', g.groupCriteria],
    ['grading.individualCriteria', g.individualCriteria],
  ] as const) {
    if (list.length === 0) add(key, 'Au moins un critère est requis.');
    const ids = list.map((c) => c.id);
    if (new Set(ids).size !== ids.length) add(key, 'Identifiants de critères en double.');
    if (list.some((c) => !c.label.trim() || !(c.weight > 0))) add(key, 'Chaque critère a un libellé et un poids > 0.');
    if (list.length > 0 && list.every((c) => c.optional)) add(key, 'Au moins un critère doit être obligatoire.');
  }
  if (!(g.maxGrade > 0)) add('grading.maxGrade', 'La note maximale doit être positive.');
  if (!Number.isInteger(g.decimals) || g.decimals < 0 || g.decimals > 4)
    add('grading.decimals', 'Arrondi entre 0 et 4 décimales.');
  const ranks = g.prizes.map((p) => p.rank);
  if (new Set(ranks).size !== ranks.length) add('grading.prizes', 'Rangs de prix en double.');
  if (g.prizes.some((p) => p.bonus < 0 || p.bonus > g.maxGrade)) add('grading.prizes', 'Bonus invalide.');

  const b = e.booking;
  if (!(b.slotMinutes >= 15 && b.slotMinutes <= 240))
    add('booking.slotMinutes', 'Durée de créneau entre 15 et 240 minutes.');
  if (b.maxActivePerTeam !== null && b.maxActivePerTeam < 1) add('booking.maxActivePerTeam', 'Limite invalide.');
  if (b.minLeadMinutes < 0 || b.bufferMinutes < 0) add('booking', 'Délais invalides.');

  const statusIds = e.depositStatuses.map((s) => s.id);
  if (statusIds.length === 0) add('depositStatuses', 'Au moins un statut de dépôt est requis.');
  if (new Set(statusIds).size !== statusIds.length) add('depositStatuses', 'Statuts de dépôt en double.');

  if (!Number.isInteger(e.finalistsCount) || e.finalistsCount < 0)
    add('finalistsCount', 'Nombre de finalistes invalide.');
  if (e.reminderOffsetsMinutes.some((m) => !Number.isInteger(m) || m <= 0))
    add('reminderOffsetsMinutes', 'Rappels invalides.');
  if (!(e.attendanceAlertThreshold >= 0 && e.attendanceAlertThreshold <= 1)) {
    add('attendanceAlertThreshold', 'Le seuil d’assiduité est entre 0 et 100 %.');
  }
  return issues;
}

/** Registration is open when the phase says so and the current time is inside the configured window. */
export function isRegistrationOpen(e: Pick<Edition, 'phase' | 'dates' | 'archived'>, now: Date): boolean {
  if (e.archived || e.phase !== 'registration') return false;
  const t = now.getTime();
  const { registrationOpensAt: opens, registrationDeadline: deadline } = e.dates;
  return (!opens || t >= opens.getTime()) && (!deadline || t < deadline.getTime());
}

/** Members may edit the project sheet until `sheetDeadline`, or while registration is open if unset. */
export function isSheetEditable(e: Pick<Edition, 'phase' | 'dates' | 'archived'>, now: Date): boolean {
  if (e.archived) return false;
  const deadline = e.dates.sheetDeadline;
  return deadline ? now.getTime() < deadline.getTime() : isRegistrationOpen(e, now);
}
