/**
 * Domain model of the Challenge d'Entreprendre app.
 *
 * Pure TypeScript: no Angular and no Firebase imports, so everything here and in
 * the sibling domain modules can be unit tested in isolation. Dates are plain JS
 * `Date` objects; the data layer converts Firestore Timestamps on read.
 *
 * Identity: people are identified by their lowercase institutional email, which is
 * also the roster document id. Students can be placed in a team (by the
 * coordinator or by auto-assignment) before they ever sign in, so membership
 * cannot depend on a Firebase uid.
 */

export type Role = 'student' | 'supervisor' | 'evaluator' | 'expert' | 'coordinator';
/** `admin` is global (collection `admins`), the other roles are per edition. */
export type AppRole = Role | 'admin';

export const EDITION_ROLES: readonly Role[] = ['student', 'supervisor', 'evaluator', 'expert', 'coordinator'];
export const STAFF_ROLES: readonly AppRole[] = ['coordinator', 'admin'];

export type ProgramId = string;

export interface ProgramDef {
  id: ProgramId;
  label: string;
}

export type EditionPhase = 'setup' | 'registration' | 'teamsLocked' | 'challenge' | 'grading' | 'closed';
export const EDITION_PHASES: readonly EditionPhase[] = [
  'setup',
  'registration',
  'teamsLocked',
  'challenge',
  'grading',
  'closed',
];

export interface CompositionRule {
  min: number;
  max: number;
}

export interface TeamRules {
  /** Total size bounds for mixed teams. */
  minSize: number;
  maxSize: number;
  /** Per-program bounds for mixed teams, e.g. ING4 4..4, LM3 1..2. */
  composition: Record<ProgramId, CompositionRule>;
  /** Programs whose students form their own teams (e.g. ISIPA). */
  isolatedPrograms: ProgramId[];
  isolatedTeamSize: CompositionRule;
  /** `block`: the app and the security rules refuse a join that breaks a maximum. `flag`: only reported. */
  enforcement: 'block' | 'flag';
}

export interface Criterion {
  id: string;
  label: string;
  weight: number;
  /** Optional criteria may be marked "not applicable" (e.g. regulatory compliance). */
  optional: boolean;
  description?: string;
}

export interface Prize {
  rank: number;
  label: string;
  bonus: number;
}

/** What to do with a student marked absent at a validated evaluation. */
export type AbsentPolicy = 'exclude' | 'zeroIndividual' | 'zeroStage';
/** What to do when a student has no validated week evaluation. */
export type MissingWeekPolicy = 'juryOnly' | 'zero';

export interface GradingWeights {
  week: number;
  jury: number;
  individual: number;
  group: number;
}

export interface GradingConfig {
  weights: GradingWeights;
  groupCriteria: Criterion[];
  individualCriteria: Criterion[];
  prizes: Prize[];
  maxGrade: number;
  decimals: number;
  absentPolicy: AbsentPolicy;
  missingWeekPolicy: MissingWeekPolicy;
}

export interface BookingConfig {
  /** Teams may book only while this is true (security rules check it). */
  enabled: boolean;
  slotMinutes: number;
  /** Maximum upcoming bookings per team, null = unlimited. */
  maxActivePerTeam: number | null;
  /** A slot cannot be booked less than this many minutes before it starts. */
  minLeadMinutes: number;
  /** Minimum gap required between a meeting and another team activity. */
  bufferMinutes: number;
}

export type ColorName = 'medium' | 'primary' | 'secondary' | 'tertiary' | 'success' | 'warning' | 'danger';

export interface DepositStatusDef {
  id: string;
  label: string;
  color: ColorName;
}

export interface EditionDates {
  registrationOpensAt: Date | null;
  registrationDeadline: Date | null;
  /** Project sheet stays editable by members until this date; null = same as registration. */
  sheetDeadline: Date | null;
  challengeStart: Date | null;
  challengeEnd: Date | null;
}

export interface Edition {
  id: string;
  name: string;
  year: number;
  phase: EditionPhase;
  archived: boolean;
  dates: EditionDates;
  programs: ProgramDef[];
  /** Lowercase domains accepted at import, e.g. ["sesame.com.tn"]. Empty = any domain. */
  allowedEmailDomains: string[];
  teamRules: TeamRules;
  grading: GradingConfig;
  booking: BookingConfig;
  depositStatuses: DepositStatusDef[];
  finalistsCount: number;
  reminderOffsetsMinutes: number[];
  /** Attendance rate under which a student is flagged on the dashboard (0..1). */
  attendanceAlertThreshold: number;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface AppConfig {
  activeEditionId: string | null;
}

export interface RosterEntry {
  /** Lowercase email, also the document id. */
  email: string;
  firstName: string;
  lastName: string;
  program: ProgramId | null;
  roles: Role[];
  /** Firebase uid, set when the person signs in for the first time. */
  uid: string | null;
  teamId: string | null;
  active: boolean;
  linkedAt?: Date | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface TeamMember {
  firstName: string;
  lastName: string;
  program: ProgramId | null;
}

export interface ProjectSheet {
  title: string;
  need: string;
  solution: string;
  moodleUrl: string;
  updatedAt?: Date | null;
  updatedByEmail?: string | null;
}

export interface Team {
  id: string;
  name: string;
  /** Kept in sync with `members` keys; used by queries and by the security rules. */
  memberEmails: string[];
  members: Record<string, TeamMember>;
  /** Kept in sync with `members`; lets the security rules enforce program caps. */
  programCounts: Record<ProgramId, number>;
  createdByEmail: string;
  supervisorEmail: string | null;
  supervisorName: string | null;
  /** Evaluators assigned through evaluations; grants them read access to the team. */
  evaluatorEmails: string[];
  sheet: ProjectSheet;
  depositStatus: string | null;
  finalist: boolean;
  prizeRank: number | null;
  autoAssigned: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

export interface Invitation {
  /** Deterministic: `${teamId}__${toEmail}` (the security rules rely on it). */
  id: string;
  teamId: string;
  teamName: string;
  toEmail: string;
  fromEmail: string;
  fromName: string;
  status: InvitationStatus;
  createdAt?: Date | null;
  respondedAt?: Date | null;
}

export type AudienceType = 'all' | 'programs' | 'teams' | 'staff';

export interface Audience {
  type: AudienceType;
  programs: ProgramId[];
  teamIds: string[];
}

export type WorkshopKind = 'workshop' | 'pitch' | 'jury' | 'event' | 'other';
export const WORKSHOP_KINDS: readonly WorkshopKind[] = ['workshop', 'pitch', 'jury', 'event', 'other'];

export interface Workshop {
  id: string;
  title: string;
  description: string;
  kind: WorkshopKind;
  start: Date;
  end: Date;
  room: string;
  audience: Audience;
  trackAttendance: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface Slot {
  id: string;
  expertEmail: string;
  expertName: string;
  start: Date;
  end: Date;
  location: string;
  /** Mirrors the existence of `bookings/{slotId}` (enforced by the security rules). */
  booked: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface Booking {
  /** Same id as the slot: one booking per slot. */
  id: string;
  slotId: string;
  teamId: string;
  teamName: string;
  bookedByEmail: string;
  expertEmail: string;
  start: Date;
  end: Date;
  location: string;
  topic: string;
  /** Team members at booking time: lets the expert notify the team without reading the team document. */
  teamEmails?: string[];
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';
export type ActivityType = 'workshop' | 'booking';

export interface AttendanceRecord {
  status: AttendanceStatus;
  teamId: string | null;
}

export interface AttendanceSheet {
  /** `${activityType}_${activityId}` */
  id: string;
  activityType: ActivityType;
  activityId: string;
  title: string;
  start: Date;
  records: Record<string, AttendanceRecord>;
  updatedByEmail: string;
  updatedAt?: Date | null;
}

export type EvaluationStage = 'week' | 'jury';
export const EVALUATION_STAGES: readonly EvaluationStage[] = ['week', 'jury'];

export type EvaluationStatus = 'todo' | 'in_progress' | 'done' | 'team_absent' | 'evaluator_absent';
export const EVALUATION_STATUSES: readonly EvaluationStatus[] = [
  'todo',
  'in_progress',
  'done',
  'team_absent',
  'evaluator_absent',
];

/** Score per criterion id; null = not applicable (optional criteria) or not entered yet. */
export type ScoreMap = Record<string, number | null>;

export interface IndividualScore {
  criteria: ScoreMap;
  absent: boolean;
}

export interface Evaluation {
  id: string;
  stage: EvaluationStage;
  teamId: string;
  teamName: string;
  evaluatorEmail: string;
  evaluatorName: string;
  status: EvaluationStatus;
  locked: boolean;
  groupScores: ScoreMap;
  /** Keyed by student email. */
  individualScores: Record<string, IndividualScore>;
  /** Members at assignment time (email -> display data). */
  members: Record<string, TeamMember>;
  scheduledAt: Date | null;
  room: string;
  validatedAt: Date | null;
  /** Incremented on every staff change made while locked; each revision has an audit entry. */
  revision: number;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type ResultStatus = 'complete' | 'incomplete';

export interface StudentResult {
  email: string;
  firstName: string;
  lastName: string;
  program: ProgramId | null;
  teamId: string;
  teamName: string;
  weekGrades: number[];
  weekAvg: number | null;
  juryGrade: number | null;
  finalBeforeBonus: number | null;
  bonus: number;
  final: number | null;
  status: ResultStatus;
  issues: string[];
  computedAt?: Date | null;
  computedByEmail?: string;
}

export interface AuditEntry {
  id: string;
  actorEmail: string;
  action: string;
  path: string;
  before: unknown;
  after: unknown;
  reason: string | null;
  at?: Date | null;
}

export type NotificationKind = 'workshop' | 'booking' | 'evaluation' | 'team' | 'broadcast';

export interface QueuedNotification {
  id: string;
  editionId: string;
  toEmails: string[];
  title: string;
  body: string;
  kind: NotificationKind;
  link: string | null;
  /** The team or meeting the notice is about (required outside the staff). */
  teamId?: string;
  slotId?: string;
  createdByEmail: string;
  channels: ('push' | 'email')[];
  createdAt?: Date | null;
  sentAt: Date | null;
}

export interface AdminEntry {
  email: string;
  addedByEmail: string;
  addedAt?: Date | null;
}

export function fullName(p: { firstName?: string; lastName?: string } | null | undefined): string {
  if (!p) return '';
  return `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim();
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
