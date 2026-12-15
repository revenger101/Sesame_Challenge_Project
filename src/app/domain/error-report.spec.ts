import {
  describeError,
  ERROR_LIMITS,
  errorReference,
  errorSignature,
  groupReports,
  isMissingGoogleServices,
  isOutdatedApp,
  isWorthReporting,
  type ErrorReport,
} from './error-report';

const report = (over: Partial<ErrorReport>): ErrorReport => ({
  id: 'r',
  editionId: 'e2027',
  actorEmail: 'a@sesame.com.tn',
  message: 'Boom',
  stack: '',
  code: null,
  page: '/app/home',
  version: 'abc1234',
  platform: 'web',
  userAgent: 'test',
  createdAt: new Date(2027, 0, 1),
  ...over,
});

describe('describeError', () => {
  it('reads errors, texts, wrapped rejections and plain objects', () => {
    expect(describeError(new Error('Boom')).message).toBe('Boom');
    expect(describeError('texte').message).toBe('texte');
    expect(describeError({ rejection: new Error('inner') }).message).toBe('inner');
    expect(describeError({ a: 1 }).message).toBe('{"a":1}');
    expect(describeError(undefined).message).toBe('undefined');
    expect(describeError(null).message).toBe('null');
    const loop: Record<string, unknown> = {};
    loop['self'] = loop;
    expect(describeError(loop).message).toBe('[object Object]');
  });

  it('keeps the Firebase code and respects the limits of the rules', () => {
    const err = Object.assign(new Error('x'.repeat(9000)), { code: 'permission-denied', stack: 'y'.repeat(9000) });
    const d = describeError(err);
    expect(d.code).toBe('permission-denied');
    expect(d.message).toHaveLength(ERROR_LIMITS.message);
    expect(d.stack).toHaveLength(ERROR_LIMITS.stack);
  });
});

describe('what is reported', () => {
  it('skips a lost connection, browser noise and an outdated app', () => {
    expect(isWorthReporting(new Error('Cannot read properties of null'))).toBe(true);
    expect(isWorthReporting(Object.assign(new Error('x'), { code: 'permission-denied' }))).toBe(true);
    expect(isWorthReporting(Object.assign(new Error('x'), { code: 'unavailable' }))).toBe(false);
    expect(isWorthReporting(new Error('ResizeObserver loop completed with undelivered notifications.'))).toBe(false);
    expect(isWorthReporting(new TypeError('Failed to fetch'))).toBe(false);
    const chunk = new TypeError('Failed to fetch dynamically imported module: https://x/chunk-A.js');
    expect(isWorthReporting(chunk)).toBe(false);
    expect(isOutdatedApp(chunk)).toBe(true);
    expect(isOutdatedApp(new TypeError('Failed to fetch'))).toBe(false);
  });
});

describe('groupReports', () => {
  it('ignores ids and numbers, counts people, puts the latest first', () => {
    expect(errorSignature({ message: 'No team a1B2 at 12', code: null })).toBe(
      errorSignature({ message: 'No team zz9 at 7', code: null }),
    );
    const groups = groupReports([
      report({ id: '1', message: 'No team t1', createdAt: new Date(2027, 0, 1) }),
      report({ id: '2', message: 'Autre', createdAt: new Date(2027, 0, 2) }),
      report({
        id: '3',
        message: 'No team t2',
        actorEmail: 'b@sesame.com.tn',
        page: '/app/team',
        createdAt: new Date(2027, 0, 3),
      }),
    ]);
    expect(groups.map((g) => g.reports.map((r) => r.id))).toEqual([['3', '1'], ['2']]);
    expect(groups[0].people).toBe(2);
    expect(groups[0].latest.id).toBe('3');
    expect(groups[0].pages).toEqual(['/app/home', '/app/team']);
  });
});

describe('errorReference', () => {
  it('prefers the error code', () => {
    expect(errorReference({ code: 'auth/internal-error', message: 'Firebase: Error (auth/internal-error).' })).toBe(
      'auth/internal-error',
    );
  });

  it('falls back on a shortened message', () => {
    expect(errorReference(new TypeError('x is not a function'))).toBe('x is not a function');
    const long = errorReference(new Error('a'.repeat(300)));
    expect(long).toHaveLength(100);
    expect(long?.endsWith('…')).toBe(true);
  });

  it('gives nothing when there is nothing to show', () => {
    expect(errorReference({})).toBeNull();
    expect(errorReference(undefined)).toBeNull();
  });
});

describe('isMissingGoogleServices', () => {
  it('recognises a phone without Google services', () => {
    expect(
      isMissingGoogleServices(
        new Error(
          'getCredentialAsync no provider dependencies found - please ensure the desired provider dependencies are added',
        ),
      ),
    ).toBe(true);
    expect(isMissingGoogleServices({ code: 'SERVICE_MISSING', message: '' })).toBe(true);
  });

  it('leaves other errors alone', () => {
    expect(isMissingGoogleServices({ code: 'CREDENTIAL_NOT_AVAILABLE', message: 'No credentials available' })).toBe(
      false,
    );
    expect(isMissingGoogleServices({ code: 'auth/invalid-credential', message: '' })).toBe(false);
  });
});
