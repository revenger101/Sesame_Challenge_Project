import { type Browser, type Page, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { current, settle, signIn } from '../fixtures';

/** UI review: every screen at phone size, top and bottom. Output: screens-out/ (not committed). */
const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'screens-out');
const D = 'sesame.com.tn';

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  execFileSync(process.execPath, ['scripts/run-ts.mjs', 'scripts/seed-emulator.ts', '--registration'], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, GCLOUD_PROJECT: 'demo-challenge' },
  });
});

async function as(browser: Browser, email: string | null, fn: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    baseURL: 'http://127.0.0.1:4310',
    locale: 'fr-FR',
    timezoneId: 'Africa/Tunis',
  });
  const page = await context.newPage();
  try {
    if (email) await signIn(page, email);
    await fn(page);
  } finally {
    await context.close();
  }
}

/** Top of the screen, then the bottom when the content scrolls. */
async function shoot(page: Page, key: string): Promise<void> {
  try {
    await settle(page);
  } catch {
    /* keep going: a stuck loader is a finding too */
  }
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, `${key}.png`) });
  const scrolled = await current(page)
    .locator('ion-content')
    .last()
    .evaluate(async (el: any) => {
      const s = await el.getScrollElement();
      if (s.scrollHeight - s.clientHeight < 120) return false;
      s.scrollTop = s.scrollHeight;
      return true;
    })
    .catch(() => false);
  if (scrolled) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${key}~bas.png`) });
  }
}

async function visit(page: Page, url: string, key: string): Promise<void> {
  await page.goto(url);
  await shoot(page, key);
}

async function first(page: Page, list: string, key: string): Promise<void> {
  await page.goto(list);
  await settle(page).catch(() => undefined); // a page still loading is captured as it is
  const item = current(page)
    .locator('ion-item[detail], ion-item[button], a[href*="/"] ion-item, ion-card[button]')
    .first();
  if (await item.count()) {
    await item.click();
    await page.waitForTimeout(1200);
    await shoot(page, key);
  }
}

async function menu(page: Page, key: string): Promise<void> {
  const button = page.locator('ion-menu-button:visible').first();
  if (await button.count()) {
    await button.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT, `${key}.png`) });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }
}

test('public', async ({ browser }) => {
  await as(browser, null, async (p) => {
    for (const [u, k] of [
      ['/auth/login', '01-public-login'],
      ['/auth/register', '01-public-register'],
      ['/auth/forgot', '01-public-forgot'],
      ['/auth/not-allowed', '01-public-not-allowed'],
      ['/installer', '01-public-installer'],
      ['/confidentialite', '01-public-confidentialite'],
      ['/aide', '01-public-aide'],
    ])
      await visit(p, u, k);
  });
});

test('etudiant', async ({ browser }) => {
  await as(browser, `etudiant.ing4@${D}`, async (p) => {
    await visit(p, '/app/home', '02-etudiant-home');
    await menu(p, '02-etudiant-menu');
    for (const r of ['team', 'slots', 'calendar', 'inbox', 'profile']) await visit(p, `/app/${r}`, `02-etudiant-${r}`);
    await visit(p, '/aide', '02-etudiant-aide');
  });
  await as(browser, `etudiant.sans.equipe@${D}`, async (p) => {
    await visit(p, '/app/home', '02-etudiant-sans-equipe-home');
    await visit(p, '/app/team', '02-etudiant-sans-equipe-team');
  });
});

test('encadrant, jury, expert', async ({ browser }) => {
  await as(browser, `encadrant1@${D}`, async (p) => {
    await visit(p, '/app/home', '03-encadrant-home');
    await menu(p, '03-encadrant-menu');
    await visit(p, '/app/supervision', '03-encadrant-supervision');
    await first(p, '/app/supervision', '03-encadrant-team-view');
  });
  await as(browser, `jury1@${D}`, async (p) => {
    await visit(p, '/app/home', '04-jury-home');
    await visit(p, '/app/evaluations', '04-jury-evaluations');
    await first(p, '/app/evaluations', '04-jury-grading');
  });
  await as(browser, `expert1@${D}`, async (p) => {
    await visit(p, '/app/home', '05-expert-home');
    await visit(p, '/app/slots', '05-expert-slots');
  });
});

test('coordination', async ({ browser }) => {
  await as(browser, `coordination@${D}`, async (p) => {
    await visit(p, '/app/home', '06-coord-home');
    await menu(p, '06-coord-menu');
    for (const r of [
      'dashboard',
      'people',
      'people/import',
      'teams',
      'teams/auto',
      'workshops',
      'attendance',
      'slots',
      'evaluations',
      'results',
      'settings',
      'broadcast',
      'exports',
      'audit',
    ])
      await visit(p, `/app/admin/${r}`, `06-coord-${r.replace('/', '-')}`);
    await first(p, '/app/admin/teams', '06-coord-team-detail');
    await first(p, '/app/admin/attendance', '06-coord-attendance-sheet');
  });
  await as(browser, `admin@${D}`, async (p) => {
    for (const r of ['editions', 'errors', 'admins']) await visit(p, `/app/admin/${r}`, `07-admin-${r}`);
  });
});
