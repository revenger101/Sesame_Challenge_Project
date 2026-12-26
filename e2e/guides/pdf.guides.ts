import { type Browser, type BrowserContextOptions, type Page, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { GUIDES } from '../../src/app/features/help/guides';
import { current, settle, signIn } from '../fixtures';

import { esc, fileName, guideHtml } from './layout';

/**
 * PDF user guides, one per audience: the text of the « Aide » page, with
 * screenshots of the sample edition. Screenshots are keyed `guide.topic`; a
 * topic without one is laid out as text only. Leave out screens that differ in
 * production (push notifications and the Android download need its settings).
 */

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'guides-pdf');
const SHOTS = path.join(OUT, 'captures');
const BASE_URL = 'http://127.0.0.1:4310';
const D = 'sesame.com.tn';

const PHONE: BrowserContextOptions = {
  viewport: { width: 390, height: 780 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
};
const DESKTOP: BrowserContextOptions = { viewport: { width: 1366, height: 820 }, deviceScaleFactor: 2 };

/** Guides shown with desktop screenshots; the others with phone ones. */
const DESKTOP_GUIDES = new Set(['coordination']);

test.describe.configure({ mode: 'serial' });

test.beforeAll(() => {
  fs.rmSync(SHOTS, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });
});

function seed(registration: boolean): void {
  execFileSync(
    process.execPath,
    ['scripts/run-ts.mjs', 'scripts/seed-emulator.ts', ...(registration ? ['--registration'] : [])],
    { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, GCLOUD_PROJECT: 'demo-challenge' } },
  );
}

/** Runs `fn` in a fresh browser session, signed in as `email` (or signed out). */
async function as(
  browser: Browser,
  device: BrowserContextOptions,
  email: string | null,
  fn: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({
    ...device,
    baseURL: BASE_URL,
    locale: 'fr-FR',
    timezoneId: 'Africa/Tunis',
  });
  // Toasts are transient: keep them out of the pictures.
  await context.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'ion-toast { display: none !important; }';
      document.head.append(style);
    });
  });
  const page = await context.newPage();
  try {
    if (email) await signIn(page, email);
    await fn(page);
  } finally {
    await context.close();
  }
}

async function go(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await settle(page);
  await page.waitForTimeout(600);
}

async function tab(page: Page, label: string): Promise<void> {
  await current(page).locator('ion-segment-button, [role=tab]', { hasText: label }).click();
  await settle(page);
  await page.waitForTimeout(400);
}

/** Screenshot of the screen, after bringing `text` into view when given. */
async function shot(page: Page, key: string, text?: string): Promise<void> {
  if (text) {
    await current(page).getByText(text, { exact: false }).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
  }
  await page.screenshot({ path: path.join(SHOTS, `${key}.png`) });
}

/** Opens the first row (or card) of a list that leads to a detail page. */
async function openFirst(page: Page): Promise<void> {
  await current(page).locator('a.ds-row, a.ds-card--link').first().click();
  await page.waitForURL(/\/app\/[a-z]+\/[^/]+$/);
  await settle(page);
  await page.waitForTimeout(600);
}

test('captures, inscriptions ouvertes', async ({ browser }) => {
  seed(true);
  await as(browser, PHONE, null, async (page) => {
    await go(page, '/auth/register');
    await shot(page, 'debut.compte');
    await go(page, '/auth/login');
    await shot(page, 'debut.connexion');
  });
  await as(browser, PHONE, `etudiant.sans.equipe@${D}`, async (page) => {
    await go(page, '/app/team');
    await shot(page, 'etudiant.equipe-creer');
  });
  await as(browser, PHONE, `etudiant.ing4@${D}`, async (page) => {
    await go(page, '/app/home');
    await shot(page, 'debut.navigation');
    await go(page, '/app/team');
    await shot(page, 'etudiant.equipe-conformite');
    await tab(page, 'Fiche projet');
    await shot(page, 'etudiant.fiche-projet');
    // « Quitter l’équipe » sits in the ⋯ menu.
    await current(page).getByRole('button', { name: 'Plus d’actions sur l’équipe' }).click();
    await page.locator('ion-action-sheet').waitFor();
    await page.waitForTimeout(500);
    await shot(page, 'etudiant.equipe-quitter');
  });
});

test('captures, semaine du Challenge', async ({ browser }) => {
  seed(false);
  await as(browser, PHONE, `etudiant.ing4@${D}`, async (page) => {
    await go(page, '/app/slots');
    await shot(page, 'etudiant.rendez-vous');
    await go(page, '/app/calendar');
    await shot(page, 'etudiant.programme');
  });
  await as(browser, PHONE, `encadrant1@${D}`, async (page) => {
    await go(page, '/app/supervision');
    await shot(page, 'encadrant.mes-equipes');
    await openFirst(page);
    await shot(page, 'encadrant.fiche-equipe');
  });
  await as(browser, PHONE, `jury1@${D}`, async (page) => {
    await go(page, '/app/evaluations');
    await shot(page, 'evaluateur.mes-evaluations');
    await openFirst(page);
    await shot(page, 'evaluateur.noter');
    await tab(page, 'Remarques');
    await shot(page, 'evaluateur.remarques');
    // The checklist ends the page, above the bar fixed at the bottom.
    await current(page)
      .locator('ion-content')
      .first()
      .evaluate((c) => (c as HTMLElement & { scrollToBottom: (d: number) => Promise<void> }).scrollToBottom(0));
    await page.waitForTimeout(400);
    await shot(page, 'evaluateur.valider');
  });
  await as(browser, PHONE, `expert1@${D}`, async (page) => {
    await go(page, '/app/slots');
    await shot(page, 'expert.creneaux-suivre');
    await current(page).getByRole('button', { name: 'Créneaux', exact: true }).click();
    const sheet = page.locator('ion-modal.ds-sheet').last();
    await sheet.waitFor();
    await sheet.locator('.ds-chip', { hasText: 'mar. 29' }).click();
    await page.waitForTimeout(600);
    await shot(page, 'expert.creneaux-ajouter');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await current(page).locator('button.ds-row--slot', { hasText: 'Réservé' }).first().click();
    await page.waitForTimeout(700);
    await shot(page, 'expert.creneaux-modifier');
  });
  await as(browser, DESKTOP, `coordination@${D}`, async (page) => {
    const pages: [string, string, string?][] = [
      ['parametres', '/app/admin/settings'],
      ['personnes', '/app/admin/people/import'],
      ['equipes', '/app/admin/teams'],
      ['affectation-auto', '/app/admin/teams/auto'],
      ['ateliers', '/app/admin/workshops'],
      ['presences', '/app/admin/attendance'],
      ['creneaux', '/app/admin/slots'],
      ['evaluations', '/app/admin/evaluations'],
      ['resultats', '/app/admin/results'],
      ['diffusion', '/app/admin/broadcast'],
      ['suivi', '/app/admin/dashboard'],
    ];
    for (const [topic, url] of pages) {
      await go(page, url);
      await shot(page, `coordination.${topic}`);
    }
  });
  await as(browser, DESKTOP, `admin@${D}`, async (page) => {
    await go(page, '/app/admin/editions');
    await shot(page, 'coordination.administration');
  });
});

test('PDF', async ({ browser }) => {
  const page = await browser.newPage();
  const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(new Date());
  for (const [i, guide] of GUIDES.entries()) {
    await page.setContent(guideHtml(guide, { root: ROOT, shots: SHOTS, date, desktop: DESKTOP_GUIDES.has(guide.id) }), {
      waitUntil: 'load',
    });
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({
      path: path.join(OUT, `${String(i + 1).padStart(2, '0')} - ${fileName(guide.title)}.pdf`),
      format: 'A4',
      printBackground: true,
      margin: { top: '16mm', bottom: '18mm', left: '16mm', right: '16mm' },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;padding:0 16mm;font:8px Arial,sans-serif;color:#5a6680;display:flex;justify-content:space-between">
        <span>Challenge d’Entreprendre · ${esc(guide.title)}</span>
        <span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    });
  }
  await page.close();
  console.log(`Guides PDF : ${OUT}`);
});
