import { type Browser, type Page, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { settle, signIn } from '../fixtures';

/** Phase 3 check: student and public screens at phone size. Output: screens-out/p3/. */
const ROOT = path.resolve(__dirname, '../..');
/** SCREENS_SCHEME=dark: the same screens in dark mode, in screens-out/p3-dark/. */
const DARK = process.env['SCREENS_SCHEME'] === 'dark';
const OUT = path.join(ROOT, 'screens-out', DARK ? 'p3-dark' : 'p3');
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

test('public screens', async ({ browser }) => {
  await as(browser, '', false, async (p) => {
    // Headless phones may not paint the entrance animation of the first page: the second shot shows the form.
    await shot(p, '/auth/login', '01-connexion');
    await p.getByRole('button', { name: 'Se connecter' }).click();
    await shot(p, null, '02-connexion-erreurs');
    await shot(p, '/auth/register', '03-inscription');
    await p.locator('ion-input[name=password] input').fill('abc');
    await p.getByRole('button', { name: 'Créer mon compte' }).click();
    await shot(p, null, '04-inscription-erreurs');
    await shot(p, '/auth/forgot?email=etudiant.ing4@sesame.com.tn', '05-oubli');
    await shot(p, '/aide?guide=etudiant', '06-aide');
    await p
      .getByRole('button', { name: /Rejoindre une équipe/ })
      .first()
      .click();
    await shot(p, null, '07-aide-ouvert');
    await p.locator('ion-searchbar input').fill('rendez-vous');
    await shot(p, null, '08-aide-recherche');
    await shot(p, '/confidentialite', '09-confidentialite');
  });
});

test('student with a team', async ({ browser }) => {
  await as(browser, `etudiant.ing4@${D}`, false, async (p) => {
    await shot(p, '/app/home', '10-accueil');
    await scrollDown(p);
    await shot(p, null, '11-accueil-bas');
    await shot(p, '/app/team', '12-equipe');
    await scrollDown(p);
    await shot(p, null, '13-equipe-bas');
    await p.getByRole('button', { name: 'Inviter' }).click();
    await shot(p, null, '14-inviter');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(500);
    await p.getByRole('button', { name: 'Plus d’actions sur l’équipe' }).click();
    await shot(p, null, '15-menu');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(500);
    await tab(p, /Fiche projet/).click();
    await shot(p, null, '16-fiche');
    await tab(p, /Conseils/).click();
    await shot(p, null, '17-conseils');
    await shot(p, '/app/slots', '18-reserver');
    await p
      .getByRole('button', { name: /^Réserver .+ à / })
      .first()
      .click();
    await shot(p, null, '19-reserver-feuille');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(500);
    await tab(p, /Nos rendez-vous/).click();
    await shot(p, null, '20-nos-rdv');
    await shot(p, '/app/calendar', '21-agenda');
    await shot(p, '/app/inbox', '22-messages');
  });
});

test('student without a team', async ({ browser }) => {
  await as(browser, `etudiant.sans.equipe@${D}`, false, async (p) => {
    await shot(p, '/app/home', '23-accueil-sans-equipe');
    await shot(p, '/app/team', '24-equipe-sans-equipe');
    await shot(p, '/app/slots', '25-reserver-sans-equipe');
  });
});

test('other roles keep their home', async ({ browser }) => {
  await as(browser, `jury1@${D}`, false, async (p) => {
    await shot(p, '/app/home', '26-accueil-jury');
  });
  await as(browser, `admin@${D}`, true, async (p) => {
    await shot(p, '/app/home', '27-accueil-admin-ordinateur');
    await shot(p, '/app/calendar', '28-agenda-ordinateur');
  });
});
