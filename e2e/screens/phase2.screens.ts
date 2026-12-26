import { type Browser, type Page, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { settle, signIn } from '../fixtures';

/** Phase 2 check: new navigation (tabs, avatar, Plus, Moi) at phone and computer size. Output: screens-out/p2/. */
const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'screens-out', 'p2');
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

async function as(browser: Browser, email: string, wide: boolean, fn: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext(
    wide
      ? {
          viewport: { width: 1366, height: 860 },
          baseURL: 'http://127.0.0.1:4310',
          locale: 'fr-FR',
          timezoneId: 'Africa/Tunis',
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
        },
  );
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await signIn(page, email);
    await fn(page);
  } finally {
    if (errors.length) fs.appendFileSync(path.join(OUT, 'errors.txt'), `${email}: ${errors.join('\n')}\n`);
    await context.close();
  }
}

async function shot(page: Page, url: string, key: string): Promise<void> {
  await page.goto(url);
  try {
    await settle(page);
  } catch {
    /* a stuck loader is a finding too */
  }
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, `${key}.png`) });
}

test('student', async ({ browser }) => {
  await as(browser, `etudiant.ing4@${D}`, false, async (p) => {
    await shot(p, '/app/home', 'etudiant-accueil');
    await shot(p, '/app/calendar', 'etudiant-agenda');
    await shot(p, '/app/profile', 'etudiant-moi');
  });
});

test('expert, supervisor, evaluator', async ({ browser }) => {
  await as(browser, `expert1@${D}`, false, async (p) => shot(p, '/app/slots', 'expert-creneaux'));
  await as(browser, `encadrant1@${D}`, false, async (p) => shot(p, '/app/supervision', 'encadrant'));
  await as(browser, `jury1@${D}`, false, async (p) => shot(p, '/app/evaluations', 'jury'));
});

test('coordination and admin', async ({ browser }) => {
  await as(browser, `coordination@${D}`, false, async (p) => {
    await shot(p, '/app/admin/dashboard', 'coord-pilotage');
    await shot(p, '/app/more', 'coord-plus');
    await shot(p, '/app/admin/people', 'coord-personnes');
    await shot(p, '/app/profile', 'coord-moi');
  });
  await as(browser, `admin@${D}`, false, async (p) => shot(p, '/app/more', 'admin-plus'));
  await as(browser, `admin@${D}`, true, async (p) => {
    await shot(p, '/app/admin/dashboard', 'admin-ordinateur');
    await shot(p, '/app/profile', 'admin-ordinateur-moi');
  });
});
