import { type Browser, type Page, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { settle, signIn } from '../fixtures';

/** Phase 4 check: supervisor, evaluator and expert screens at phone size. Output: screens-out/p4/. */
const ROOT = path.resolve(__dirname, '../..');
/** SCREENS_SCHEME=dark: the same screens in dark mode, in screens-out/p4-dark/. */
const DARK = process.env['SCREENS_SCHEME'] === 'dark';
const OUT = path.join(ROOT, 'screens-out', DARK ? 'p4-dark' : 'p4');
const D = 'sesame.com.tn';

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  execFileSync(process.execPath, ['scripts/run-ts.mjs', 'scripts/seed-emulator.ts'], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, GCLOUD_PROJECT: 'demo-challenge' },
  });
});

async function as(browser: Browser, email: string, wide: boolean, fn: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext(
    wide
      ? {
          viewport: { width: 1366, height: 860 },
          baseURL: 'http://127.0.0.1:4310',
          locale: 'fr-FR',
          timezoneId: 'Africa/Tunis',
          colorScheme: DARK ? 'dark' : 'light',
        }
      : {
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
          userAgent:
            'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          baseURL: 'http://127.0.0.1:4310',
          locale: 'fr-FR',
          timezoneId: 'Africa/Tunis',
          colorScheme: DARK ? 'dark' : 'light',
        },
  );
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    if (email) await signIn(page, email);
    await fn(page);
  } finally {
    if (errors.length) fs.appendFileSync(path.join(OUT, 'errors.txt'), `${email}: ${errors.join('\n')}\n`);
    await context.close();
  }
}

async function shot(page: Page, url: string | null, key: string): Promise<void> {
  if (url) {
    await page.goto(url);
    await settle(page).catch(() => undefined); // a stuck loader is a finding too
  }
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, `${key}.png`) });
}

/** Scrolls the current ion-content to its end, for a second picture of long pages. */
async function scrollDown(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const contents = [...document.querySelectorAll('ion-content')] as (HTMLElement & {
      scrollToBottom: (d: number) => Promise<void>;
    })[];
    const visible = contents.filter((c) => c.offsetParent !== null && !c.closest('.ion-page-hidden'));
    await visible.at(-1)?.scrollToBottom(0);
  });
}

const tab = (page: Page, name: RegExp) => page.locator('.ion-page:not(.ion-page-hidden)').getByRole('tab', { name });

const open = (page: Page) => page.locator('.ion-page:not(.ion-page-hidden)');

test('supervisor', async ({ browser }) => {
  await as(browser, `encadrant1@${D}`, false, async (p) => {
    await shot(p, '/app/home', '01-encadrant-accueil');
    await shot(p, '/app/supervision', '02-encadrement');
    await open(p).locator('a.ds-card--link').first().click();
    await settle(p).catch(() => undefined);
    await shot(p, null, '03-equipe-membres');
    await tab(p, /^Fiche projet/).click();
    await shot(p, null, '04-equipe-fiche');
    await tab(p, /^Conseils/).click();
    await shot(p, null, '05-equipe-conseils');
  });
});

test('evaluator', async ({ browser }) => {
  await as(browser, `jury1@${D}`, false, async (p) => {
    await shot(p, '/app/home', '10-jury-accueil');
    await shot(p, '/app/evaluations', '11-evaluations');
    await tab(p, /^Validées/).click();
    await shot(p, null, '12-evaluations-validees');
    const done = open(p).locator('a.ds-row').first();
    if (await done.count()) {
      await done.click();
      await settle(p).catch(() => undefined);
      await shot(p, null, '13-evaluation-resume');
      await scrollDown(p);
      await shot(p, null, '14-evaluation-resume-bas');
    }
    await shot(p, '/app/evaluations', '15-retour');
    await open(p).locator('a.ds-row').first().click();
    await settle(p).catch(() => undefined);
    await shot(p, null, '16-noter-groupe');
    await open(p).locator('.ds-stepper input').first().fill('15.5');
    await open(p).locator('.ds-stepper input').first().blur();
    await shot(p, null, '17-noter-groupe-saisi');
    await tab(p, /^Individuel/).click();
    await shot(p, null, '18-noter-individuel');
    await tab(p, /^Remarques/).click();
    await shot(p, null, '19-noter-remarques');
    await open(p).getByRole('button', { name: 'Plus d’actions sur l’évaluation' }).click();
    await p.waitForTimeout(500);
    await shot(p, null, '20-noter-menu');
    await p.locator('ion-action-sheet button', { hasText: 'Déroulement du passage' }).click();
    await p.waitForTimeout(700);
    await shot(p, null, '21-noter-deroulement');
  });
});

test('expert', async ({ browser }) => {
  await as(browser, `expert1@${D}`, false, async (p) => {
    await shot(p, '/app/home', '30-expert-accueil');
    await shot(p, '/app/slots', '31-creneaux');
    const row = open(p).locator('button.ds-row--slot').first();
    if (await row.count()) {
      await row.click();
      await p.waitForTimeout(700);
      await shot(p, null, '32-creneau-feuille');
      await p.keyboard.press('Escape');
      await p.waitForTimeout(500);
    }
    await shot(p, '/app/slots?add=1', '33-ajouter');
  });
});

test('coordination grading', async ({ browser }) => {
  await as(browser, `coordination@${D}`, false, async (p) => {
    await shot(p, '/app/admin/evaluations', '40-admin-evaluations');
  });
});
