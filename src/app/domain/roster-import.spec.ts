import { buildImportPreview, detectColumns, matchProgram, parseRoles } from './roster-import';
import { edition } from './testing/fixtures';

const programs = edition().programs;

describe('detectColumns', () => {
  it('matches French headers regardless of accents and case', () => {
    expect(detectColumns(['NOM', 'Prénom', 'Adresse institutionnelle', 'Formation'])).toEqual({
      lastName: 'NOM',
      firstName: 'Prénom',
      email: 'Adresse institutionnelle',
      program: 'Formation',
    });
  });
});

describe('matchProgram / parseRoles', () => {
  it('matches programs by id or label', () => {
    expect(matchProgram('ing 4', programs)).toBe('ING4');
    expect(matchProgram('Licence Management 3e année', programs)).toBe('LM3');
    expect(matchProgram('MBA', programs)).toBeNull();
  });

  it('parses French role names', () => {
    expect(parseRoles('Encadrant; Évaluateur')).toEqual({ roles: ['supervisor', 'evaluator'], unknown: [] });
    expect(parseRoles('chef').unknown).toEqual(['chef']);
  });
});

describe('buildImportPreview', () => {
  const rows = [
    { Nom: 'Ben Ali', Prénom: 'Amel', Email: 'Amel.BenAli@sesame.com.tn ', Formation: 'ING4' },
    { Nom: 'Trabelsi', Prénom: 'Omar', Email: 'omar@sesame.com.tn', Formation: 'LM3' },
    { Nom: '', Prénom: '', Email: '', Formation: '' },
    { Nom: 'Doublon', Prénom: 'X', Email: 'amel.benali@sesame.com.tn', Formation: 'ING4' },
    { Nom: 'Externe', Prénom: 'Y', Email: 'y@gmail.com', Formation: 'ING4' },
    { Nom: 'Inconnu', Prénom: 'Z', Email: 'z@sesame.com.tn', Formation: 'MBA' },
    { Nom: 'Sans', Prénom: 'Formation', Email: 'w@sesame.com.tn', Formation: '' },
    { Nom: 'Mauvais', Prénom: 'Mail', Email: 'pas-un-mail', Formation: 'LM3' },
  ];

  const preview = buildImportPreview(rows, {
    programs,
    allowedDomains: ['sesame.com.tn'],
    existing: new Map([
      ['omar@sesame.com.tn', { firstName: 'Omar', lastName: 'Trabelsi', program: 'ING4', roles: ['student' as const] }],
    ]),
  });

  it('normalises emails and keeps valid rows', () => {
    expect(preview.rows.map((r) => r.email)).toEqual(['amel.benali@sesame.com.tn', 'omar@sesame.com.tn']);
    expect(preview.rows[0]).toMatchObject({ row: 2, action: 'create', program: 'ING4', roles: ['student'] });
  });

  it('detects updates of existing entries', () => {
    expect(preview.rows[1]).toMatchObject({ action: 'update', changes: ['program'] });
  });

  it('reports every invalid row with its spreadsheet line', () => {
    expect(preview.errors.map((e) => [e.row, e.code])).toEqual([
      [5, 'duplicate_in_file'],
      [6, 'domain_not_allowed'],
      [7, 'unknown_program'],
      [8, 'missing_value'],
      [9, 'invalid_email'],
    ]);
    expect(preview.summary).toEqual({ total: 7, valid: 2, create: 1, update: 1, unchanged: 0, invalid: 5 });
  });

  it('fails fast when a required column is missing', () => {
    const p = buildImportPreview([{ Nom: 'A', Formation: 'ING4' }], {
      programs,
      allowedDomains: [],
      existing: new Map(),
    });
    expect(p.errors.map((e) => e.field)).toEqual(['firstName', 'email']);
  });
});
