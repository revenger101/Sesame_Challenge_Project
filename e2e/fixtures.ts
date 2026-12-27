import { expect, test as base, type BrowserContext, type Locator, type Page } from '@playwright/test';

/** Password of every seeded account (scripts/seed-emulator.ts). */
export const PASSWORD = 'Challenge2027!';
export const EDITION = 'e2027';

/** Console noise that is not a bug of the app. */
const IGNORED = /Download the Ionic|DevTools|Falling back to memory cache|NG05604/i;
/** Requests cut on purpose: Firestore closes its listen channels when the page changes. */
const ABORTED = /ERR_ABORTED|NS_BINDING_ABORTED|cancelled|Load request cancelled/i;

function watch(page: Page, issues: string[]): void {
  page.on('pageerror', (e) => issues.push(`page error: ${e.message.split('\n')[0]}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !IGNORED.test(m.text())) issues.push(`console: ${m.text().slice(0, 300)}`);
  });
  page.on('requestfailed', (r) => {
    const failure = r.failure()?.errorText ?? '';
    if (!ABORTED.test(failure)) issues.push(`request failed: ${r.url().slice(0, 120)} ${failure}`);
  });
}

interface Fixtures {
  /** Page errors, console errors and failed requests: every test ends by checking there were none. */
  issues: string[];
  /** A second person on their own device, with the same screen as the test. */
  otherDevice: () => Promise<Page>;
}

export const test = base.extend<Fixtures>({
  issues: [
    async ({ page }, use) => {
      const issues: string[] = [];
      watch(page, issues);
      await use(issues);
      expect(issues, 'errors in the browser').toEqual([]);
    },
    { auto: true },
  ],
  otherDevice: async (
    {
      browser,
      contextOptions,
      baseURL,
      locale,
      timezoneId,
      viewport,
      userAgent,
      isMobile,
      hasTouch,
      deviceScaleFactor,
      issues,
    },
    use,
  ) => {
    const contexts: BrowserContext[] = [];
    await use(async () => {
      const context = await browser.newContext({
        ...contextOptions,
        baseURL,
        locale,
        timezoneId,
        viewport,
        userAgent,
        isMobile,
        hasTouch,
        deviceScaleFactor,
      });
      contexts.push(context);
      const page = await context.newPage();
      watch(page, issues);
      return page;
    });
    await Promise.all(contexts.map((c) => c.close()));
  },
});
export { expect };

/** Drop the errors a test causes on purpose, such as the server refusing a wrong password. */
export function expectIssues(issues: string[], pattern: RegExp): void {
  const kept = issues.filter((i) => !pattern.test(i));
  issues.splice(0, issues.length, ...kept);
}

/** The visible Ionic page: Ionic keeps the previous pages in the DOM, hidden. */
export const current = (page: Page): Locator => page.locator('.ion-page:not(.ion-page-hidden)').last();

/** Wait for loaders and skeletons to go. */
export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('domcontentloaded');
  await expect(page.locator('ion-content ion-spinner, ion-skeleton-text')).toHaveCount(0, { timeout: 15_000 });
}

export async function signIn(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/auth/login');
  await page.locator('ion-input[name=email] input').fill(email);
  await page.locator('ion-input[name=password] input').fill(password);
  // Safari can drop a click made the instant the button becomes enabled: click
  // again until the app opens (a second click during sign-in does nothing).
  const submit = page.locator('ion-button[type=submit]', { hasText: 'Se connecter' });
  await expect(submit).not.toHaveClass(/button-disabled/);
  await expect(async () => {
    if (!/\/app\//.test(page.url())) await submit.click({ timeout: 5_000 });
    await page.waitForURL(/\/app\//, { timeout: 10_000, waitUntil: 'commit' });
  }).toPass({ timeout: 40_000 });
  await settle(page);
}

export async function open(page: Page, route: string): Promise<void> {
  await page.goto(`/app/${route}`);
  await settle(page);
}

/** Text of the last toast (Ionic renders it in a shadow root). */
export async function toastText(page: Page): Promise<string> {
  const toast = page.locator('ion-toast').last();
  await toast.waitFor({ state: 'attached' });
  return toast.evaluate((el) => String((el as HTMLElement & { message?: unknown }).message ?? ''));
}

/** Answer the open alert: optional text in its field, then a button. */
export async function answerAlert(page: Page, button: string, text?: string): Promise<void> {
  const alert = page.locator('ion-alert').last();
  await alert.waitFor({ state: 'visible' });
  if (text !== undefined) await alert.locator('input, textarea').first().fill(text);
  await alert.locator('button', { hasText: button }).click();
  await alert.waitFor({ state: 'detached' });
}

// ── Firestore emulator, for setup and checks (the owner token skips the rules) ──

type Value = Record<string, unknown>;

function decode(v: Value | undefined): unknown {
  if (!v) return undefined;
  if ('stringValue' in v) return v['stringValue'];
  if ('integerValue' in v) return Number(v['integerValue']);
  if ('doubleValue' in v) return v['doubleValue'];
  if ('booleanValue' in v) return v['booleanValue'];
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v['timestampValue'];
  if ('arrayValue' in v) return ((v['arrayValue'] as { values?: Value[] }).values ?? []).map(decode);
  if ('mapValue' in v) return fields((v['mapValue'] as { fields?: Record<string, Value> }).fields);
  return v;
}
const fields = (f: Record<string, Value> = {}): Record<string, unknown> =>
  Object.fromEntries(Object.entries(f).map(([k, v]) => [k, decode(v)]));

const documentsUrl = (): string =>
  `http://${process.env['FIRESTORE_EMULATOR_HOST'] ?? '127.0.0.1:8080'}/v1/projects/demo-challenge/databases/(default)/documents`;

export type Doc = Record<string, unknown> & { id: string };

/** Every document of a collection of the edition (or, with `root`, of a top-level collection). */
export async function editionDocs(collection: string, root = false): Promise<Doc[]> {
  const parent = root ? documentsUrl() : `${documentsUrl()}/editions/${EDITION}`;
  const res = await fetch(`${parent}:runQuery`, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collection }] } }),
  });
  const rows = (await res.json()) as { document?: { name: string; fields?: Record<string, Value> } }[];
  return rows.flatMap((r) =>
    r.document ? [{ id: r.document.name.split('/').pop()!, ...fields(r.document.fields) }] : [],
  );
}

export async function editionDoc(path: string): Promise<Doc> {
  const res = await fetch(`${documentsUrl()}/editions/${EDITION}/${path}`, {
    headers: { Authorization: 'Bearer owner' },
  });
  const d = (await res.json()) as { name: string; fields?: Record<string, Value> };
  return { id: d.name.split('/').pop()!, ...fields(d.fields) };
}
