import { EDITION_ROLES, normalizeEmail, type ProgramDef, type Role, type RosterEntry } from './models';

/**
 * Validation of a student list imported from Excel (spec 4.2: nom, prénom,
 * adresse institutionnelle, formation). Header names are matched loosely
 * (accents, case and punctuation ignored, French or English).
 */

export type ImportField = 'lastName' | 'firstName' | 'email' | 'program' | 'roles';

const HEADER_ALIASES: Record<ImportField, string[]> = {
  lastName: ['nom', 'lastname', 'nomdefamille', 'surname', 'familyname'],
  firstName: ['prenom', 'firstname', 'givenname', 'prenoms'],
  email: ['email', 'mail', 'courriel', 'adresseinstitutionnelle', 'emailinstitutionnel', 'adresseemail', 'adressemail'],
  program: ['formation', 'program', 'programme', 'filiere', 'niveau', 'classe', 'parcours'],
  roles: ['role', 'roles'],
};

const ROLE_ALIASES: Record<string, Role> = {
  etudiant: 'student',
  student: 'student',
  encadrant: 'supervisor',
  supervisor: 'supervisor',
  evaluateur: 'evaluator',
  evaluator: 'evaluator',
  jury: 'evaluator',
  expert: 'expert',
  experttsp: 'expert',
  coordinateur: 'coordinator',
  coordinator: 'coordinator',
};

export function normalizeKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email);
}

export type ImportErrorCode =
  | 'missing_column'
  | 'missing_value'
  | 'invalid_email'
  | 'domain_not_allowed'
  | 'unknown_program'
  | 'unknown_role'
  | 'duplicate_in_file';

export interface ImportError {
  /** 1-based spreadsheet row (row 1 = header). 0 for file-level errors. */
  row: number;
  code: ImportErrorCode;
  field?: ImportField;
  value?: string;
}

export interface ImportRow {
  row: number;
  email: string;
  firstName: string;
  lastName: string;
  program: string | null;
  roles: Role[];
  action: 'create' | 'update';
  /** Fields that would change on an existing entry. */
  changes: ('firstName' | 'lastName' | 'program' | 'roles')[];
}

export interface ImportPreview {
  columns: Partial<Record<ImportField, string>>;
  rows: ImportRow[];
  errors: ImportError[];
  summary: { total: number; valid: number; create: number; update: number; unchanged: number; invalid: number };
}

/** Maps spreadsheet headers to fields. Returns the original header for each recognised field. */
export function detectColumns(headers: readonly string[]): Partial<Record<ImportField, string>> {
  const out: Partial<Record<ImportField, string>> = {};
  for (const header of headers) {
    const key = normalizeKey(header);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [ImportField, string[]][]) {
      if (!out[field] && aliases.includes(key)) out[field] = header;
    }
  }
  return out;
}

export function matchProgram(raw: string, programs: readonly ProgramDef[]): string | null {
  const key = normalizeKey(raw);
  if (!key) return null;
  return programs.find((p) => normalizeKey(p.id) === key || normalizeKey(p.label) === key)?.id ?? null;
}

export function parseRoles(raw: string): { roles: Role[]; unknown: string[] } {
  const roles = new Set<Role>();
  const unknown: string[] = [];
  for (const part of raw.split(/[,;/|]+/)) {
    const key = normalizeKey(part);
    if (!key) continue;
    const role = ROLE_ALIASES[key] ?? (EDITION_ROLES as readonly string[]).find((r) => r === key);
    if (role) roles.add(role as Role);
    else unknown.push(part.trim());
  }
  return { roles: [...roles], unknown };
}

const cell = (row: Record<string, unknown>, header: string | undefined): string =>
  header === undefined ? '' : String(row[header] ?? '').trim();

export function buildImportPreview(
  rawRows: readonly Record<string, unknown>[],
  options: {
    programs: readonly ProgramDef[];
    allowedDomains: readonly string[];
    existing: ReadonlyMap<string, Pick<RosterEntry, 'firstName' | 'lastName' | 'program' | 'roles'>>;
  },
): ImportPreview {
  const headers = [...new Set(rawRows.flatMap((r) => Object.keys(r)))];
  const columns = detectColumns(headers);
  const errors: ImportError[] = [];
  const rows: ImportRow[] = [];

  for (const required of ['lastName', 'firstName', 'email'] as const) {
    if (!columns[required]) errors.push({ row: 0, code: 'missing_column', field: required });
  }
  if (errors.length > 0) {
    return {
      columns,
      rows,
      errors,
      summary: { total: rawRows.length, valid: 0, create: 0, update: 0, unchanged: 0, invalid: rawRows.length },
    };
  }

  const seen = new Map<string, number>();
  const domains = options.allowedDomains.map((d) => d.toLowerCase().replace(/^@/, ''));
  let invalidRows = 0;

  rawRows.forEach((raw, index) => {
    const rowNumber = index + 2;
    const rowErrors: ImportError[] = [];
    const lastName = cell(raw, columns.lastName);
    const firstName = cell(raw, columns.firstName);
    const email = normalizeEmail(cell(raw, columns.email));
    const programRaw = cell(raw, columns.program);
    const rolesRaw = cell(raw, columns.roles);

    if (!lastName && !firstName && !email && !programRaw) return; // blank line

    if (!lastName) rowErrors.push({ row: rowNumber, code: 'missing_value', field: 'lastName' });
    if (!firstName) rowErrors.push({ row: rowNumber, code: 'missing_value', field: 'firstName' });
    if (!email) {
      rowErrors.push({ row: rowNumber, code: 'missing_value', field: 'email' });
    } else if (!isValidEmail(email)) {
      rowErrors.push({ row: rowNumber, code: 'invalid_email', field: 'email', value: email });
    } else if (domains.length > 0 && !domains.includes(email.split('@')[1])) {
      rowErrors.push({ row: rowNumber, code: 'domain_not_allowed', field: 'email', value: email });
    } else if (seen.has(email)) {
      rowErrors.push({
        row: rowNumber,
        code: 'duplicate_in_file',
        field: 'email',
        value: `${email} (ligne ${seen.get(email)})`,
      });
    }

    const parsedRoles = rolesRaw ? parseRoles(rolesRaw) : { roles: [] as Role[], unknown: [] };
    for (const u of parsedRoles.unknown)
      rowErrors.push({ row: rowNumber, code: 'unknown_role', field: 'roles', value: u });
    const roles: Role[] = parsedRoles.roles.length > 0 ? parsedRoles.roles : ['student'];

    let program: string | null = null;
    if (programRaw) {
      program = matchProgram(programRaw, options.programs);
      if (!program) rowErrors.push({ row: rowNumber, code: 'unknown_program', field: 'program', value: programRaw });
    } else if (roles.includes('student')) {
      rowErrors.push({ row: rowNumber, code: 'missing_value', field: 'program' });
    }

    if (email && !seen.has(email)) seen.set(email, rowNumber);
    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      invalidRows += 1;
      return;
    }

    const before = options.existing.get(email);
    const changes: ImportRow['changes'] = [];
    if (before) {
      if (before.firstName !== firstName) changes.push('firstName');
      if (before.lastName !== lastName) changes.push('lastName');
      if (before.program !== program) changes.push('program');
      const mergedRoles = [...new Set([...before.roles, ...roles])];
      if (mergedRoles.length !== before.roles.length) changes.push('roles');
    }
    rows.push({
      row: rowNumber,
      email,
      firstName,
      lastName,
      program,
      roles,
      action: before ? 'update' : 'create',
      changes,
    });
  });

  const create = rows.filter((r) => r.action === 'create').length;
  const update = rows.filter((r) => r.action === 'update' && r.changes.length > 0).length;
  return {
    columns,
    rows,
    errors,
    summary: {
      total: rows.length + invalidRows,
      valid: rows.length,
      create,
      update,
      unchanged: rows.length - create - update,
      invalid: invalidRows,
    },
  };
}
