import { type Browser, type Page, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

import { settle, signIn } from '../fixtures';

/**
 * Phase 6 check: « Moi » with the « Apparence » choice, in light and dark.
 * The other screens in dark mode: SCREENS_SCHEME=dark with the phase 3–5
 * scripts. Output: screens-out/p6/.
 */
const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'screens-out', 'p6');

test.beforeAll(() => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
});

async function phone(browser: Browser, scheme: 'light' | 'dark', fn: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    baseURL: 'http://127.0.0.1:4310',
    locale: 'fr-FR',
    timezoneId: 'Africa/Tunis',
    colorScheme: scheme,
  });
  const page = await context.newPage();
  try {
    await signIn(page, 'etudiant.ing4@sesame.com.tn');
    await fn(page);
  } finally {
    await context.close();
  }
}

test('« Moi » in light and dark', async ({ browser }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await phone(browser, scheme, async (page) => {
      await page.goto('/app/profile');
      await settle(page);
      await page.waitForTimeout(600);
      await page.locator('#theme-label').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(OUT, `moi-${scheme}.png`) });
    });
  }
});
