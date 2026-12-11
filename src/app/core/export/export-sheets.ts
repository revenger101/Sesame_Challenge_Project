import { checkComposition } from '../../domain/composition';
import { stageOutcome, weightedScore } from '../../domain/grading';
import type {
  AttendanceSheet,
  AttendanceStatus,
  AuditEntry,
  Booking,
  Edition,
  Evaluation,
  RosterEntry,
  Slot,
  StudentResult,
  Team,
  Workshop,
} from '../../domain/models';
import { roundTo } from '../../domain/stats';
import {
  ATTENDANCE_LABELS,
  AUDIENCE_LABELS,
  EVALUATION_STATUS_LABELS,
  ROLE_LABELS,
  STAGE_LABELS,
  WORKSHOP_KIND_LABELS,
} from '../i18n/fr';

import type { Cell, SheetSpec } from './export.service';

/**
 * Excel sheets of the backoffice, built from the live data. Pure functions: the
 * same sheet is produced from the page that owns the data and from the central
 * Exports page.
 */

type Row = Record<string, Cell>;

const teamNameMap = (teams: readonly Team[]) => new Map(teams.map((t) => [t.id, t.name]));
const byName = (a: { lastName: string; firstName: string }, b: { lastName: string; firstName: string }) =>
  a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName);

export function peopleSheet(roster: readonly RosterEntry[], teams: readonly Team[]): SheetSpec {
  const names = teamNameMap(teams);
  const rows: Row[] = [...roster].sort(byName).map((p) => ({
    Nom: p.lastName,
    Prénom: p.firstName,
    'Adresse institutionnelle': p.email,
    Formation: p.program ?? '',
    Rôles: p.roles.map((r) => ROLE_LABELS[r]).join(', '),
    Équipe: p.teamId ? (names.get(p.teamId) ?? '') : '',
    'Compte activé': !!p.uid,
    Actif: p.active,
  }));
  return { name: 'Personnes', rows };
}

export function teamsSheet(teams: readonly Team[], edition: Edition): SheetSpec {
  const statuses = new Map(edition.depositStatuses.map((s) => [s.id, s.label]));
  const prizes = new Map(edition.grading.prizes.map((p) => [p.rank, p.label]));
  const rows: Row[] = [...teams]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((t) => {
      const report = checkComposition(Object.values(t.members), edition.teamRules);
      return {
        Équipe: t.name,
        Membres: t.memberEmails.length,
        ...Object.fromEntries(edition.programs.map((p) => [p.id, t.programCounts[p.id] ?? 0])),
        Conforme: report.compliant,
        Encadrant: t.supervisorName ?? '',
        'E-mail encadrant': t.supervisorEmail ?? '',
        'Titre du projet': t.sheet.title,
        Besoin: t.sheet.need,
        Solution: t.sheet.solution,
        'Lien Moodle': t.sheet.moodleUrl,
        'Statut du dépôt': t.depositStatus ? (statuses.get(t.depositStatus) ?? t.depositStatus) : '',
        Finaliste: t.finalist,
        Prix: t.prizeRank !== null ? (prizes.get(t.prizeRank) ?? `Rang ${t.prizeRank}`) : '',
        'Affectation automatique': t.autoAssigned,
      };
    });
  return { name: 'Équipes', rows };
}

export function membersSheet(teams: readonly Team[]): SheetSpec {
  const rows: Row[] = [...teams]
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((t) =>
      Object.entries(t.members)
        .map(([email, m]) => ({ email, ...m }))
        .sort(byName)
        .map((m) => ({
          Équipe: t.name,
          Nom: m.lastName,
          Prénom: m.firstName,
          'Adresse institutionnelle': m.email,
          Formation: m.program ?? '',
        })),
    );
  return { name: 'Membres', rows };
}

export function workshopsSheet(workshops: readonly Workshop[], teams: readonly Team[]): SheetSpec {
  const names = teamNameMap(teams);
  const rows: Row[] = [...workshops]
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .map((w) => ({
      Titre: w.title,
      Type: WORKSHOP_KIND_LABELS[w.kind],
      Début: w.start,
      Fin: w.end,
      Salle: w.room,
      Public: AUDIENCE_LABELS[w.audience.type],
      Détail:
        w.audience.type === 'programs'
          ? w.audience.programs.join(', ')
          : w.audience.type === 'teams'
            ? w.audience.teamIds.map((id) => names.get(id) ?? id).join(', ')
            : '',
      'Feuille de présence': w.trackAttendance,
      Description: w.description,
    }));
  return { name: 'Ateliers', rows };
}

export function slotsSheet(slots: readonly Slot[], bookings: readonly Booking[]): SheetSpec {
  const bySlot = new Map(bookings.map((b) => [b.slotId, b]));
  const rows: Row[] = [...slots]
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .map((s) => {
      const b = s.booked ? bySlot.get(s.id) : undefined;
      return {
        Expert: s.expertName,
        'E-mail expert': s.expertEmail,
        Début: s.start,
        Fin: s.end,
        Lieu: s.location,
        Réservé: s.booked,
        Équipe: b?.teamName ?? '',
        Sujet: b?.topic ?? '',
        'Réservé par': b?.bookedByEmail ?? '',
      };
    });
  return { name: 'Créneaux experts', rows };
}

export function attendanceSheets(
  sheets: readonly AttendanceSheet[],
  roster: readonly RosterEntry[],
  teams: readonly Team[],
): SheetSpec[] {
  const people = new Map(roster.map((p) => [p.email, p]));
  const names = teamNameMap(teams);
  const detail: Row[] = [];
  const perStudent = new Map<string, Record<AttendanceStatus, number>>();
  for (const sheet of [...sheets].sort((a, b) => a.start.getTime() - b.start.getTime())) {
    for (const [email, rec] of Object.entries(sheet.records)) {
      const p = people.get(email);
      detail.push({
        Activité: sheet.title,
        Type: sheet.activityType === 'workshop' ? 'Atelier' : 'Rendez-vous',
        Date: sheet.start,
        Nom: p?.lastName ?? '',
        Prénom: p?.firstName ?? '',
        'Adresse institutionnelle': email,
        Formation: p?.program ?? '',
        Équipe: rec.teamId ? (names.get(rec.teamId) ?? '') : '',
        Statut: ATTENDANCE_LABELS[rec.status],
      });
      const c = perStudent.get(email) ?? { present: 0, late: 0, absent: 0, excused: 0 };
      c[rec.status] += 1;
      perStudent.set(email, c);
    }
  }
  const summary: Row[] = [...perStudent.entries()]
    .map(([email, c]) => ({ email, c, p: people.get(email) }))
    .sort((a, b) => (a.p?.lastName ?? a.email).localeCompare(b.p?.lastName ?? b.email))
    .map(({ email, c, p }) => {
      const counted = c.present + c.late + c.absent;
      return {
        Nom: p?.lastName ?? '',
        Prénom: p?.firstName ?? '',
        'Adresse institutionnelle': email,
        Formation: p?.program ?? '',
        Présent: c.present,
        'En retard': c.late,
        Absent: c.absent,
        Excusé: c.excused,
        'Assiduité (%)': counted ? roundTo(((c.present + c.late) / counted) * 100, 1) : null,
      };
    });
  return [
    { name: 'Assiduité par étudiant', rows: summary },
    { name: 'Présences (détail)', rows: detail },
  ];
}

export function evaluationsSheet(evaluations: readonly Evaluation[]): SheetSpec {
  const rows: Row[] = [...evaluations]
    .sort(
      (a, b) =>
        a.teamName.localeCompare(b.teamName) ||
        a.stage.localeCompare(b.stage) ||
        a.evaluatorName.localeCompare(b.evaluatorName),
    )
    .map((ev) => ({
      Équipe: ev.teamName,
      Étape: STAGE_LABELS[ev.stage],
      Évaluateur: ev.evaluatorName,
      'E-mail évaluateur': ev.evaluatorEmail,
      Horaire: ev.scheduledAt,
      Salle: ev.room,
      Statut: EVALUATION_STATUS_LABELS[ev.status],
      Verrouillée: ev.locked,
      'Validée le': ev.validatedAt,
      Révisions: ev.revision,
    }));
  return { name: 'Évaluations', rows };
}

/** One row per student and evaluation, every criterion in its own column: the deliberation file. */
export function scoresSheet(evaluations: readonly Evaluation[], edition: Edition): SheetSpec {
  const g = edition.grading;
  const r = (v: number | null) => (v === null ? null : roundTo(v, g.decimals));
  const rows: Row[] = [];
  const sorted = [...evaluations].sort(
    (a, b) => a.teamName.localeCompare(b.teamName) || a.stage.localeCompare(b.stage),
  );
  for (const ev of sorted) {
    const group = weightedScore(ev.groupScores, g.groupCriteria);
    const members = Object.entries(ev.members)
      .map(([email, m]) => ({ email, ...m }))
      .sort(byName);
    for (const m of members) {
      const ind = ev.individualScores[m.email];
      const outcome = stageOutcome(ev, m.email, g);
      const row: Row = {
        Équipe: ev.teamName,
        Étape: STAGE_LABELS[ev.stage],
        Évaluateur: ev.evaluatorName,
        Statut: EVALUATION_STATUS_LABELS[ev.status],
        Validée: ev.locked,
        Nom: m.lastName,
        Prénom: m.firstName,
        'Adresse institutionnelle': m.email,
        Formation: m.program ?? '',
        Absent: !!ind?.absent,
      };
      for (const c of g.groupCriteria) row[`G · ${c.label}`] = ev.groupScores[c.id] ?? null;
      row['Note de groupe'] = r(group);
      for (const c of g.individualCriteria) row[`I · ${c.label}`] = ind?.criteria[c.id] ?? null;
      row['Note individuelle'] = r(weightedScore(ind?.criteria, g.individualCriteria));
      row['Note d’étape'] = outcome.kind === 'graded' ? r(outcome.grade) : null;
      rows.push(row);
    }
  }
  return { name: 'Notes détaillées', rows };
}

export function resultsSheet(results: readonly StudentResult[]): SheetSpec {
  const rows: Row[] = [...results].sort(byName).map((r) => ({
    Nom: r.lastName,
    Prénom: r.firstName,
    'Adresse institutionnelle': r.email,
    Formation: r.program ?? '',
    Équipe: r.teamName,
    'Notes de semaine': r.weekGrades.join(' ; '),
    'Moyenne semaine': r.weekAvg,
    'Mini-jury': r.juryGrade,
    'Avant bonus': r.finalBeforeBonus,
    Bonus: r.bonus,
    'Note finale': r.final,
    Statut: r.status === 'complete' ? 'Complet' : 'Incomplet',
    'Calculé le': r.computedAt ?? null,
  }));
  return { name: 'Résultats', rows };
}

const stringify = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  const text = typeof v === 'string' ? v : JSON.stringify(v);
  // Excel cells hold at most 32 767 characters.
  return text.length > 32_000 ? `${text.slice(0, 32_000)}…` : text;
};

export function auditSheet(entries: readonly AuditEntry[]): SheetSpec {
  const rows: Row[] = entries.map((a) => ({
    Date: a.at ?? null,
    Auteur: a.actorEmail,
    Action: a.action,
    Document: a.path,
    Motif: a.reason ?? '',
    Avant: stringify(a.before),
    Après: stringify(a.after),
  }));
  return { name: 'Journal', rows };
}
