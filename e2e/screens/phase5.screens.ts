import { type Browser, type Page, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { settle, signIn } from '../fixtures';

/** Phase 5 check: the backoffice at phone size. Output: screens-out/p5/. */
const ROOT = path.resolve(__dirname, '../..');
/** SCREENS_SCHEME=dark: the same screens in dark mode, in screens-out/p5-dark/. */
const DARK = process.env['SCREENS_SCHEME'] === 'dark';
const OUT = path.join(ROOT, 'screens-out', DARK ? 'p5-dark' : 'p5');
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

async function tapFirst(page: Page, selector: string): Promise<boolean> {
  const el = open(page).locator(selector).first();
  if (!(await el.count())) return false;
  await el.click();
  await page.waitForTimeout(700);
  return true;
}

test('coordination', async ({ browser }) => {
  await as(browser, `admin@${D}`, false, async (p) => {
    await shot(p, '/app/admin/dashboard', '01-pilotage');
    await scrollDown(p);
    await shot(p, null, '02-pilotage-bas');
    await shot(p, '/app/admin/dashboard', '03-pilotage-retour');
    await open(p)
      .getByRole('button', { name: /Changer de phase/ })
      .click();
    await p.waitForTimeout(700);
    await shot(p, null, '04-pilotage-phase');
    await p.keyboard.press('Escape');

    await shot(p, '/app/more', '05-plus');
    await shot(p, '/app/admin/teams', '06-equipes');
    await shot(p, '/app/admin/teams/team-1', '07-equipe-infos');
    await tab(p, /^Membres/).click();
    await shot(p, null, '08-equipe-membres');
    await tab(p, /^Évaluations/).click();
    await shot(p, null, '09-equipe-evaluations');
    await tab(p, /^Suivi/).click();
    await shot(p, null, '10-equipe-suivi');
    await tab(p, /^Infos/).click();
    await open(p)
      .getByRole('button', { name: /Encadrant/ })
      .click();
    await p.waitForTimeout(700);
    await shot(p, null, '11-equipe-encadrant');
    await p.keyboard.press('Escape');
    await shot(p, '/app/admin/teams/auto', '12-affectation-auto');
    await scrollDown(p);
    await shot(p, null, '13-affectation-auto-bas');

    await shot(p, '/app/admin/people', '14-personnes');
    if (await tapFirst(p, 'button.ds-row')) await shot(p, null, '15-personne-fiche');
    await p.keyboard.press('Escape');
    await shot(p, '/app/admin/people', '16-personnes-retour');
    await open(p)
      .getByRole('button', { name: /^Filtres/ })
      .click();
    await p.waitForTimeout(700);
    await shot(p, null, '17-personnes-filtres');
    await p.keyboard.press('Escape');
    await shot(p, '/app/admin/people/import', '18-import');

    await shot(p, '/app/admin/workshops', '19-ateliers');
    if (await tapFirst(p, 'button.ds-ev')) await shot(p, null, '20-atelier-form');
    await shot(p, '/app/admin/attendance', '21-presences');
    await shot(p, '/app/admin/attendance/workshop/w-bmc', '22-feuille-presence');

    await shot(p, '/app/admin/slots', '23-creneaux');
    await tab(p, /^Par expert/).click();
    await shot(p, null, '24-creneaux-experts');
    await tab(p, /^À venir/).click();
    await p.locator('button.ds-row--slot:visible').first().click();
    await p.waitForTimeout(700);
    await shot(p, null, '25-creneau-fiche');

    await shot(p, '/app/admin/evaluations', '26-evaluations');
    await tapFirst(p, '.ds-fab');
    await shot(p, null, '27-affecter');

    await shot(p, '/app/admin/results', '28-resultats');
    await tab(p, /^Classement/).click();
    await shot(p, null, '29-classement');
    if (await tapFirst(p, '.ds-list button.ds-row')) await shot(p, null, '30-prix');

    await shot(p, '/app/admin/settings', '31-parametres');
    await shot(p, '/app/admin/broadcast', '32-diffusion');
    await scrollDown(p);
    await shot(p, null, '33-diffusion-bas');
    await shot(p, '/app/admin/exports', '34-exports');
    await shot(p, '/app/admin/audit', '35-journal');
    await shot(p, '/app/admin/editions', '36-editions');
    await shot(p, '/app/admin/errors', '37-erreurs');
    await shot(p, '/app/admin/admins', '38-admins');
  });
});

test('coordination on a computer', async ({ browser }) => {
  await as(browser, `admin@${D}`, true, async (p) => {
    await shot(p, '/app/admin/dashboard', '50-wide-pilotage');
    await shot(p, '/app/admin/teams', '51-wide-equipes');
    await shot(p, '/app/admin/people', '52-wide-personnes');
  });
});
