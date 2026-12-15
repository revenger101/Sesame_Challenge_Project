/**
 * Technical errors sent by the app to `errorReports`, so that the admins learn
 * about a crash without waiting for someone to mention it. Pure functions: what
 * is worth reporting, what is kept of it, and how the reports are grouped.
 */

export interface ErrorReport {
  id: string;
  editionId: string;
  actorEmail: string;
  message: string;
  stack: string;
  /** Firebase error code, when there is one. */
  code: string | null;
  /** Path of the page, without its query string. */
  page: string;
  /** Build that produced the error (commit), "local" in development. */
  version: string;
  platform: string;
  userAgent: string;
  createdAt?: Date | null;
}

export interface ErrorDetails {
  message: string;
  stack: string;
  code: string | null;
}

/** Same limits as firestore.rules. */
export const ERROR_LIMITS = { message: 500, stack: 4000, code: 80, page: 200, userAgent: 400 } as const;

const CHUNK =
  /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk .* failed|module script.*MIME type/i;
/** Lost connection, or browser noise that nobody can act on. */
const NOISE = /ResizeObserver loop|^Script error\.?$|Failed to fetch|NetworkError|Load failed|client is offline/i;
const NETWORK_CODES = new Set(['unavailable', 'cancelled', 'auth/network-request-failed']);

export function describeError(err: unknown): ErrorDetails {
  // Zone-style wrappers carry the real error in `rejection`.
  const inner = (err as { rejection?: unknown } | null | undefined)?.rejection ?? err;
  const e = inner as { message?: unknown; stack?: unknown; code?: unknown } | null | undefined;
  let message: string;
  if (typeof inner === 'string') message = inner;
  else if (typeof e?.message === 'string' && e.message) message = e.message;
  else {
    try {
      message = JSON.stringify(inner) ?? String(inner);
    } catch {
      message = String(inner);
    }
  }
  return {
    message: message.slice(0, ERROR_LIMITS.message),
    stack: typeof e?.stack === 'string' ? e.stack.slice(0, ERROR_LIMITS.stack) : '',
    code: typeof e?.code === 'string' ? e.code.slice(0, ERROR_LIMITS.code) : null,
  };
}

const REFERENCE_MAX = 100;

/**
 * Short technical reference shown with "Une erreur inattendue", so that a screenshot is
 * enough to find the cause: the error code, else the start of its message.
 */
export function errorReference(err: unknown): string | null {
  const { code, message } = describeError(err);
  if (code) return code;
  const text = message.replace(/\s+/g, ' ').trim();
  if (!text || text === '{}' || text === 'undefined' || text === 'null') return null;
  return text.length > REFERENCE_MAX ? `${text.slice(0, REFERENCE_MAX - 1)}…` : text;
}

/**
 * Android without Google's services (Huawei and HarmonyOS phones, some others): the
 * phone has no Google account screen to show. Recognised by the wording of the error.
 */
const NO_GOOGLE_SERVICES =
  /provider dependencies|ProviderConfiguration|CredentialUnsupported|play services|SERVICE_(MISSING|INVALID|DISABLED)|API_UNAVAILABLE/i;

export function isMissingGoogleServices(err: unknown): boolean {
  const { code, message } = describeError(err);
  return NO_GOOGLE_SERVICES.test(`${code ?? ''} ${message}`);
}

/** A file of the previous version is gone from the server: the page must be reloaded. */
export function isOutdatedApp(err: unknown): boolean {
  return CHUNK.test(describeError(err).message);
}

export function isWorthReporting(err: unknown): boolean {
  const { message, code } = describeError(err);
  if (code && NETWORK_CODES.has(code)) return false;
  return !CHUNK.test(message) && !NOISE.test(message);
}

/** Groups the occurrences of one problem: same code, same text once ids and numbers are set aside. */
export function errorSignature(e: Pick<ErrorReport, 'message' | 'code'>): string {
  const text = e.message
    .split('\n')[0]
    .replace(/[A-Za-z0-9]*\d[A-Za-z0-9]*/g, '#')
    .trim();
  return `${e.code ?? ''}|${text}`;
}

export interface ErrorGroup {
  key: string;
  reports: ErrorReport[];
  /** Most recent occurrence. */
  latest: ErrorReport;
  people: number;
  pages: string[];
}

/** Most recent problem first. */
export function groupReports(reports: readonly ErrorReport[]): ErrorGroup[] {
  const time = (r: ErrorReport) => r.createdAt?.getTime() ?? 0;
  const groups = new Map<string, ErrorReport[]>();
  for (const r of [...reports].sort((a, b) => time(b) - time(a))) {
    const key = errorSignature(r);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups].map(([key, list]) => ({
    key,
    reports: list,
    latest: list[0],
    people: new Set(list.map((r) => r.actorEmail)).size,
    pages: [...new Set(list.map((r) => r.page))].sort(),
  }));
}
