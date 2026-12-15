import type { UnplacedReason } from '../../domain/auto-assignment';
import type { CompositionIssue } from '../../domain/composition';
import { errorReference, isOutdatedApp } from '../../domain/error-report';
import type { EvaluationIssue, ResultIssue } from '../../domain/grading';
import type { AlertCode } from '../../domain/kpi';
import type {
  AbsentPolicy,
  AppRole,
  AttendanceStatus,
  AudienceType,
  EditionPhase,
  EvaluationStage,
  EvaluationStatus,
  InvitationStatus,
  MissingWeekPolicy,
  WorkshopKind,
} from '../../domain/models';
import type { BookingRefusal } from '../../domain/overlap';
import type { ImportError, ImportField } from '../../domain/roster-import';
import { unexpectedError } from '../errors/unexpected';

/** French texts of the app: every enum label and every user-facing message. */

export const ROLE_LABELS: Record<AppRole, string> = {
  student: 'Étudiant',
  supervisor: 'Encadrant',
  evaluator: 'Évaluateur',
  expert: 'Expert TSP',
  coordinator: 'Coordinateur',
  admin: 'Administrateur',
};

export const PHASE_LABELS: Record<EditionPhase, string> = {
  setup: 'Préparation',
  registration: 'Inscriptions ouvertes',
  teamsLocked: 'Équipes clôturées',
  challenge: 'Semaine du Challenge',
  grading: 'Délibération',
  closed: 'Terminée',
};

export const EVALUATION_STATUS_LABELS: Record<EvaluationStatus, string> = {
  todo: 'À faire',
  in_progress: 'En cours',
  done: 'Terminée',
  team_absent: 'Équipe absente',
  evaluator_absent: 'Évaluateur absent',
};

export const EVALUATION_STATUS_COLORS: Record<EvaluationStatus, string> = {
  todo: 'medium',
  in_progress: 'warning',
  done: 'success',
  team_absent: 'danger',
  evaluator_absent: 'tertiary',
};

/** Actions of the audit log; an action without a label is shown by its code. */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'edition.create': 'Édition créée',
  'edition.update': 'Paramètres modifiés',
  'edition.phase': 'Phase changée',
  'edition.booking': 'Réservations ouvertes ou fermées',
  'edition.archive': 'Édition archivée',
  'edition.unarchive': 'Édition désarchivée',
  'roster.create': 'Personne ajoutée',
  'roster.roles': 'Rôles modifiés',
  'roster.delete': 'Personne retirée',
  'roster.import': 'Liste importée',
  'team.create': 'Équipe créée',
  'team.update': 'Équipe modifiée',
  'team.delete': 'Équipe supprimée',
  'team.autoAssign': 'Affectation automatique',
  'team.member.add': 'Membre ajouté',
  'team.member.move': 'Membre changé d’équipe',
  'team.member.remove': 'Membre retiré',
  'workshop.create': 'Atelier créé',
  'workshop.update': 'Atelier modifié',
  'workshop.delete': 'Atelier supprimé',
  'booking.move': 'Rendez-vous déplacé',
  'booking.cancel': 'Rendez-vous annulé',
  'evaluation.assign': 'Évaluateurs affectés',
  'evaluation.unassign': 'Évaluateur retiré',
  'evaluation.schedule': 'Évaluation replanifiée',
  'evaluation.status': 'Statut d’évaluation changé',
  'evaluation.correct': 'Notes corrigées',
  'evaluation.reopen': 'Évaluation rouverte',
  'evaluation.syncMembers': 'Membres mis à jour dans une évaluation',
  'results.publish': 'Résultats publiés',
  'notification.broadcast': 'Message diffusé',
};

export const STAGE_LABELS: Record<EvaluationStage, string> = {
  week: 'Évaluation de la semaine',
  jury: 'Mini-jury final',
};

export const INVITATION_STATUS_LABELS: Record<InvitationStatus, string> = {
  pending: 'En attente',
  accepted: 'Acceptée',
  declined: 'Refusée',
  cancelled: 'Annulée',
};

export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: 'Présent',
  late: 'En retard',
  absent: 'Absent',
  excused: 'Excusé',
};

export const ATTENDANCE_COLORS: Record<AttendanceStatus, string> = {
  present: 'success',
  late: 'warning',
  absent: 'danger',
  excused: 'medium',
};

export const WORKSHOP_KIND_LABELS: Record<WorkshopKind, string> = {
  workshop: 'Atelier',
  pitch: 'Pitch',
  jury: 'Jury',
  event: 'Événement',
  other: 'Autre',
};

export const AUDIENCE_LABELS: Record<AudienceType, string> = {
  all: 'Tous les participants',
  programs: 'Par formation',
  teams: 'Équipes choisies',
  staff: 'Équipe pédagogique',
};

export const ABSENT_POLICY_LABELS: Record<AbsentPolicy, string> = {
  exclude: "L'évaluation est ignorée pour l'étudiant absent",
  zeroIndividual: 'Note individuelle à 0, note de groupe conservée',
  zeroStage: "Note d'étape à 0",
};

export const MISSING_WEEK_POLICY_LABELS: Record<MissingWeekPolicy, string> = {
  juryOnly: 'Note finale = note du mini-jury',
  zero: 'Semaine comptée 0',
};

export const RESULT_ISSUE_LABELS: Record<ResultIssue, string> = {
  missing_jury: 'Mini-jury non validé',
  missing_week: 'Aucune évaluation de semaine validée',
  pending_evaluations: 'Évaluations non validées',
  absent_week: 'Absent à une évaluation de semaine',
  absent_jury: 'Absent au mini-jury',
  missing_scores: 'Notes manquantes',
};

export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  lastName: 'Nom',
  firstName: 'Prénom',
  email: 'Adresse institutionnelle',
  program: 'Formation',
  roles: 'Rôles',
};

export function importErrorLabel(e: ImportError): string {
  const field = e.field ? IMPORT_FIELD_LABELS[e.field] : '';
  switch (e.code) {
    case 'missing_column':
      return `Colonne « ${field} » introuvable dans le fichier`;
    case 'missing_value':
      return `${field} manquant`;
    case 'invalid_email':
      return `Adresse invalide : ${e.value}`;
    case 'domain_not_allowed':
      return `Domaine non autorisé : ${e.value}`;
    case 'unknown_program':
      return `Formation inconnue : ${e.value}`;
    case 'unknown_role':
      return `Rôle inconnu : ${e.value}`;
    case 'duplicate_in_file':
      return `Doublon : ${e.value}`;
  }
}

export function compositionIssueLabel(i: CompositionIssue): string {
  switch (i.code) {
    case 'too_small':
      return `Équipe incomplète (${i.actual}/${i.limit} minimum)`;
    case 'too_large':
      return `Équipe trop grande (${i.actual}, maximum ${i.limit})`;
    case 'program_below_min':
      return `${i.program} : ${i.actual} (minimum ${i.limit})`;
    case 'program_above_max':
      return `${i.program} : ${i.actual} (maximum ${i.limit})`;
    case 'program_not_allowed':
      return `Formation ${i.program} non prévue dans les équipes mixtes`;
    case 'program_unknown':
      return 'Membre sans formation';
    case 'mixed_isolated':
      return `${i.program} forme des équipes séparées`;
  }
}

export function bookingRefusalLabel(r: BookingRefusal): string {
  switch (r.code) {
    case 'already_booked':
      return 'Ce créneau vient d’être réservé par une autre équipe.';
    case 'in_past':
      return 'Ce créneau est passé.';
    case 'too_late':
      return `Les réservations se font au moins ${r.minLeadMinutes} min à l’avance.`;
    case 'booking_closed':
      return 'Les réservations ne sont pas ouvertes.';
    case 'limit_reached':
      return `Votre équipe a déjà ${r.max} rendez-vous à venir (maximum).`;
    case 'conflict':
      return `Conflit avec : ${r.with.map((a) => a.title).join(', ')}.`;
  }
}

export function evaluationIssueLabel(
  i: EvaluationIssue,
  criterionLabel: (id: string) => string,
  memberName: (email: string) => string,
): string {
  const crit = i.criterionId ? criterionLabel(i.criterionId) : '';
  switch (i.code) {
    case 'missing_group':
      return `Critère de groupe non noté : ${crit}`;
    case 'missing_individual':
      return `${memberName(i.email ?? '')} : ${crit} non noté`;
    case 'out_of_range':
      return `${i.email ? memberName(i.email) + ' : ' : ''}${crit} hors barème`;
    case 'no_members':
      return 'Aucun membre dans cette évaluation';
  }
}

export const UNPLACED_LABELS: Record<UnplacedReason, string> = {
  no_program: 'Formation non renseignée',
  program_not_allowed: 'Formation non prévue dans les équipes',
  no_capacity: 'Plus de place dans les équipes',
};

export function alertLabel(code: AlertCode, n: number): string {
  const s = n > 1 ? 's' : '';
  switch (code) {
    case 'students_without_team':
      return `${n} étudiant${s} sans équipe`;
    case 'non_compliant_teams':
      return `${n} équipe${s} non conforme${s}`;
    case 'teams_without_supervisor':
      return `${n} équipe${s} sans encadrant`;
    case 'teams_without_sheet':
      return `${n} fiche${s} projet incomplète${s}`;
    case 'booking_conflicts':
      return `${n} rendez-vous en conflit avec un atelier`;
    case 'teams_over_booking_limit':
      return `${n} équipe${s} au-delà de la limite de rendez-vous`;
    case 'low_attendance':
      return `${n} étudiant${s} sous le seuil d’assiduité`;
    case 'overdue_evaluations':
      return `${n} évaluation${s} en retard`;
    case 'teams_without_jury':
      return `${n} équipe${s} sans mini-jury affecté`;
    case 'inactive_accounts':
      return `${n} étudiant${s} n’${n > 1 ? 'ont' : 'a'} pas encore activé ${n > 1 ? 'leur' : 'son'} compte`;
    case 'results_outdated':
      return 'Des évaluations ont changé depuis la publication des résultats';
    case 'pending_invitations_after_deadline':
      return `${n} invitation${s} encore en attente après la clôture`;
  }
}

/** Where each dashboard alert leads in the backoffice. */
export const ALERT_LINKS: Record<AlertCode, string> = {
  students_without_team: '/app/admin/people',
  non_compliant_teams: '/app/admin/teams',
  teams_without_supervisor: '/app/admin/teams',
  teams_without_sheet: '/app/admin/teams',
  booking_conflicts: '/app/admin/slots',
  teams_over_booking_limit: '/app/admin/slots',
  low_attendance: '/app/admin/attendance',
  overdue_evaluations: '/app/admin/evaluations',
  teams_without_jury: '/app/admin/evaluations',
  inactive_accounts: '/app/admin/people',
  results_outdated: '/app/admin/results',
  pending_invitations_after_deadline: '/app/admin/teams',
};

const AUTH_ERRORS: Record<string, string> = {
  'auth/invalid-email': 'Adresse e-mail invalide.',
  'auth/user-disabled': 'Ce compte a été désactivé.',
  'auth/user-not-found': 'E-mail ou mot de passe incorrect.',
  'auth/wrong-password': 'E-mail ou mot de passe incorrect.',
  'auth/invalid-credential':
    'E-mail ou mot de passe incorrect. Si vous êtes déjà venu avec Google, choisissez « Continuer avec Google ».',
  'auth/email-already-in-use':
    'Un compte existe déjà avec cette adresse. Connectez-vous (avec Google, si vous l’avez déjà fait) ou réinitialisez le mot de passe.',
  'auth/weak-password': 'Mot de passe trop faible (8 caractères minimum).',
  'auth/too-many-requests': 'Trop de tentatives. Réessayez dans quelques minutes.',
  'auth/network-request-failed': 'Pas de connexion réseau.',
  'auth/expired-action-code': 'Ce lien a expiré. Demandez-en un nouveau.',
  'auth/invalid-action-code': 'Ce lien n’est plus valable. Demandez-en un nouveau.',
  'auth/popup-blocked':
    'Le navigateur a bloqué la fenêtre de Google. Appuyez à nouveau sur le bouton, ou autorisez les fenêtres pour ce site.',
  'auth/operation-not-allowed': 'Ce mode de connexion n’est pas encore activé. Utilisez un mot de passe.',
  'auth/unauthorized-domain': 'La connexion avec Google n’est pas autorisée depuis cette adresse web.',
  'auth/account-exists-with-different-credential':
    'Un compte avec mot de passe existe déjà pour cette adresse. Connectez-vous avec ce mot de passe, ou réinitialisez-le.',
  'auth/requires-recent-login': 'Reconnectez-vous puis recommencez.',
  // Android: no Google account on the phone, or none that Google accepts here.
  CREDENTIAL_NOT_AVAILABLE:
    'Aucun compte Google disponible sur ce téléphone. Ajoutez-en un dans les réglages, ou utilisez un mot de passe.',
};

const FIRESTORE_ERRORS: Record<string, string> = {
  'permission-denied': "Action refusée : vous n'avez pas les droits nécessaires, ou la période est close.",
  unavailable: 'Service indisponible, vérifiez votre connexion.',
  'not-found': 'Élément introuvable (il a peut-être été supprimé).',
  'already-exists': 'Cet élément existe déjà.',
  aborted: 'Conflit de mise à jour, réessayez.',
  'failed-precondition': 'Opération impossible dans l’état actuel.',
  'resource-exhausted': 'Quota atteint, réessayez plus tard.',
};

/** Refusals that the screens normally prevent: shown to the person, and worth a look. */
const SUSPECT_CODES = new Set(['permission-denied', 'failed-precondition']);

/** Typed application error whose message is already user-facing. */
export class AppError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppError';
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof AppError) return err.message;
  if (isOutdatedApp(err)) return 'L’application a été mise à jour. Rechargez la page puis recommencez.';
  const code = (err as { code?: string } | null)?.code;
  if (code && SUSPECT_CODES.has(code)) unexpectedError(err);
  if (code && AUTH_ERRORS[code]) return AUTH_ERRORS[code];
  if (code && FIRESTORE_ERRORS[code]) return FIRESTORE_ERRORS[code];
  if (code?.startsWith('firestore/') && FIRESTORE_ERRORS[code.slice(10)]) return FIRESTORE_ERRORS[code.slice(10)];
  unexpectedError(err);
  const reference = errorReference(err);
  return reference
    ? `Une erreur inattendue est survenue (code : ${reference}).`
    : 'Une erreur inattendue est survenue.';
}
