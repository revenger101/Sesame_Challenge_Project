import { checkComposition } from './composition';
import { sameValue as same } from './json';
import type { Edition, Evaluation, RosterEntry, StudentResult, Team } from './models';
import { counted } from './plural';
import { normalizeKey } from './roster-import';

export type ImpactLevel = 'danger' | 'warning' | 'info';

export interface SettingsImpact {
  level: ImpactLevel;
  message: string;
}

export interface ImpactContext {
  roster: readonly RosterEntry[];
  teams: readonly Team[];
  evaluations: readonly Evaluation[];
  results: readonly StudentResult[];
}

/** A short, unique identifier derived from a label: "Qualité du pitch" → "qualitedupitch". */
export function slugId(label: string, taken: readonly string[], fallback = 'item'): string {
  const base = normalizeKey(label).slice(0, 20) || fallback;
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base.slice(0, 17)}${n}`;
  return id;
}

/**
 * What a settings change does to the data already in the edition, shown before
 * saving: nothing is migrated automatically, so the coordinator decides knowingly.
 */
export function settingsImpact(
  before: Omit<Edition, 'id'>,
  after: Omit<Edition, 'id'>,
  ctx: ImpactContext,
): SettingsImpact[] {
  const out: SettingsImpact[] = [];
  const add = (level: ImpactLevel, message: string) => out.push({ level, message });

  // Programs
  const programIds = new Set(after.programs.map((p) => p.id));
  for (const p of before.programs) {
    if (programIds.has(p.id)) continue;
    const people = ctx.roster.filter((r) => r.program === p.id).length;
    if (people > 0)
      add(
        'danger',
        `La formation ${p.id} est retirée alors que ${counted(people, 'personne y est rattachée', 'personnes y sont rattachées')}.`,
      );
  }

  // Team rules: compliance before / after
  if (!same(before.teamRules, after.teamRules)) {
    const members = (t: Team) => Object.values(t.members);
    const teams = ctx.teams.filter((t) => t.memberEmails.length > 0);
    const compliantBefore = teams.filter((t) => checkComposition(members(t), before.teamRules).compliant).length;
    const compliantAfter = teams.filter((t) => checkComposition(members(t), after.teamRules).compliant).length;
    if (teams.length > 0) {
      add(
        compliantAfter < compliantBefore ? 'warning' : 'info',
        `Règles d’équipe modifiées : ${counted(compliantAfter, 'équipe conforme', 'équipes conformes')} sur ${teams.length} avec les nouvelles règles (actuellement ${compliantBefore}).`,
      );
    }
    if (before.teamRules.enforcement === 'flag' && after.teamRules.enforcement === 'block') {
      add(
        'info',
        'Mode « bloquer » : les adhésions qui dépassent un maximum seront refusées (les équipes existantes ne changent pas).',
      );
    }
  }

  // Criteria removed while scores exist
  for (const [kind, key] of [
    ['de groupe', 'groupCriteria'],
    ['individuel', 'individualCriteria'],
  ] as const) {
    const kept = new Set(after.grading[key].map((c) => c.id));
    for (const c of before.grading[key]) {
      if (kept.has(c.id)) continue;
      const scored = ctx.evaluations.filter((ev) =>
        key === 'groupCriteria'
          ? ev.groupScores[c.id] !== undefined && ev.groupScores[c.id] !== null
          : Object.values(ev.individualScores).some((s) => s.criteria[c.id] !== undefined && s.criteria[c.id] !== null),
      ).length;
      if (scored > 0)
        add(
          'danger',
          `Le critère ${kind} « ${c.label} » est retiré : ses notes dans ${counted(scored, 'évaluation')} ne compteront plus.`,
        );
    }
  }

  const gradingChanged = !same(before.grading, after.grading);
  if (gradingChanged && ctx.evaluations.some((e) => e.locked)) {
    add('warning', 'La notation change alors que des évaluations sont validées : les notes calculées changent.');
  }
  if (gradingChanged && ctx.results.length > 0) {
    add('warning', 'Des résultats sont publiés : republiez-les depuis la page Résultats après l’enregistrement.');
  }
  const prizeRanks = new Set(after.grading.prizes.map((p) => p.rank));
  for (const t of ctx.teams) {
    if (t.prizeRank !== null && !prizeRanks.has(t.prizeRank))
      add('warning', `L’équipe « ${t.name} » a un prix (rang ${t.prizeRank}) qui n’existe plus.`);
  }

  // Deposit statuses in use
  const statusIds = new Set(after.depositStatuses.map((s) => s.id));
  for (const s of before.depositStatuses) {
    if (statusIds.has(s.id)) continue;
    const used = ctx.teams.filter((t) => t.depositStatus === s.id).length;
    if (used > 0)
      add(
        'warning',
        `Le statut de dépôt « ${s.label} » est retiré alors que ${counted(used, 'équipe l’utilise', 'équipes l’utilisent')}.`,
      );
  }

  // Domains: people already imported with another domain keep their access.
  if (!same(before.allowedEmailDomains, after.allowedEmailDomains) && after.allowedEmailDomains.length > 0) {
    const outside = ctx.roster.filter((r) => !after.allowedEmailDomains.includes(r.email.split('@')[1] ?? '')).length;
    if (outside > 0)
      add(
        'info',
        `${counted(outside, 'personne déjà inscrite a', 'personnes déjà inscrites ont')} un autre domaine : l’accès est conservé.`,
      );
  }

  // Booking switched off while meetings are planned
  if (before.booking.enabled && !after.booking.enabled) {
    add('info', 'Les équipes ne pourront plus réserver ; les rendez-vous existants sont conservés.');
  }

  if (before.phase !== after.phase) {
    add('info', 'Changement de phase : l’accès aux inscriptions et aux réservations suit la nouvelle phase.');
  }
  return out;
}
