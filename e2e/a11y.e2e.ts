import type { Page } from '@playwright/test';

import { current, expect, open, settle, signIn, test } from './fixtures';

/**
 * Accessibility and appearance, checked on every main screen at phone size:
 *  - every button, link, tab and choice has a name a screen reader can say;
 *  - every tap target is at least 24 × 24 px (WCAG 2.2, 2.5.8), links inside
 *    a sentence excepted;
 *  - every image has a text alternative (alt="" when decorative);
 *  - the page is in French.
 * Colour contrast is checked once on the tokens (theme/variables.scss).
 */

const D = 'sesame.com.tn';

/** What a screen reader or a finger would trip on, in the screen on display. */
async function audit(page: Page): Promise<string[]> {
  await settle(page);
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const issues: string[] = [];
    if (document.documentElement.lang !== 'fr') issues.push(`lang="${document.documentElement.lang}"`);

    const shown = (el: Element): boolean => {
      if (el.closest('.ion-page-hidden, [aria-hidden="true"], [hidden], ion-modal:not(.show-modal)')) return false;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return false;
      return getComputedStyle(el).visibility !== 'hidden';
    };
    const describe = (el: Element): string => {
      const page = el.closest('.ion-page');
      const where = page ? (page.tagName.toLowerCase() === 'div' ? page.className : page.tagName.toLowerCase()) : '';
      return `<${el.tagName.toLowerCase()} class="${el.getAttribute('class') ?? ''}"> in ${where}`;
    };
    const nameOf = (el: Element): string => {
      // Ionic moves aria-label from its hosts (ion-button…) to the inner button.
      const label =
        el.getAttribute('aria-label') ?? el.shadowRoot?.querySelector('button, a')?.getAttribute('aria-label');
      if (label?.trim()) return label.trim();
      const ids = el.getAttribute('aria-labelledby');
      if (ids) {
        const text = ids
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' ')
          .trim();
        if (text) return text;
      }
      const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (text) return text;
      const img = el.querySelector('img[alt]');
      if (img?.getAttribute('alt')?.trim()) return img.getAttribute('alt')!.trim();
      return el.getAttribute('title')?.trim() ?? '';
    };

    const controls = document.querySelectorAll(
      'button, a[href], [role="button"], [role="link"], [role="tab"], [role="radio"], [role="checkbox"], ion-button, ion-back-button, ion-segment-button',
    );
    for (const el of controls) {
      if (!shown(el)) continue;
      // Ionic renders its own <button> inside these hosts: the host is checked instead.
      if (
        el.tagName === 'BUTTON' &&
        el.parentElement?.closest('ion-button, ion-back-button, ion-segment-button, ion-item')
      )
        continue;
      if (el.tagName === 'ION-BACK-BUTTON') {
        // Ionic falls back to the English "back" when the button has no text.
        const said = el.shadowRoot?.querySelector('button')?.getAttribute('aria-label') ?? '';
        if (!said || said === 'back') issues.push(`back button says "${said}": ${describe(el)}`);
      } else if (!nameOf(el)) {
        issues.push(`no name: ${describe(el)}`);
      }
      const r = el.getBoundingClientRect();
      // Inline exception: a link or button inside a sentence (text right next to it).
      const inline =
        getComputedStyle(el).display.startsWith('inline') &&
        [...(el.parentElement?.childNodes ?? [])].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      if (!inline && (r.width < 24 || r.height < 24))
        issues.push(`target ${Math.round(r.width)}×${Math.round(r.height)} px: ${describe(el)} "${nameOf(el)}"`);
    }
    for (const img of document.querySelectorAll('img')) {
      if (shown(img) && img.getAttribute('alt') === null) issues.push(`img without alt: ${img.src}`);
    }
    return [...new Set(issues)];
  });
}

async function check(page: Page, route: string): Promise<void> {
  await page.goto(route);
  const issues = await audit(page);
  expect(issues, `${route}\n${issues.join('\n')}`).toEqual([]);
}

test.describe('Accessibility on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('public pages @mobile', async ({ page }) => {
    for (const route of ['/auth/login', '/auth/register', '/auth/forgot', '/aide', '/confidentialite', '/installer'])
      await check(page, route);
  });

  test('student screens @signed-in', async ({ page }) => {
    await signIn(page, `etudiant.ing4@${D}`);
    for (const route of ['/app/home', '/app/team', '/app/slots', '/app/calendar', '/app/inbox', '/app/profile'])
      await check(page, route);
  });

  test('supervisor screens @signed-in', async ({ page }) => {
    await signIn(page, `encadrant1@${D}`);
    await check(page, '/app/supervision');
    await current(page).locator('a.ds-card--link').first().click();
    await page.waitForURL(/\/app\/supervision\/.+/);
    expect(await audit(page)).toEqual([]);
  });

  test('evaluator screens @signed-in', async ({ page }) => {
    await signIn(page, `jury1@${D}`);
    await check(page, '/app/evaluations');
    await current(page).locator('a.ds-row').first().click();
    await page.waitForURL(/\/app\/evaluations\/.+/);
    expect(await audit(page)).toEqual([]);
  });

  test('expert screens @signed-in', async ({ page }) => {
    await signIn(page, `expert1@${D}`);
    await check(page, '/app/home');
    await check(page, '/app/slots');
  });

  test('backoffice screens @signed-in', async ({ page }) => {
    await signIn(page, `admin@${D}`);
    const routes = [
      'dashboard',
      'teams',
      'teams/team-1',
      'teams/auto',
      'people',
      'people/import',
      'workshops',
      'attendance',
      'slots',
      'evaluations',
      'results',
      'settings',
      'broadcast',
      'exports',
      'audit',
      'editions',
      'errors',
      'admins',
    ];
    await check(page, '/app/more');
    for (const route of routes) await check(page, `/app/admin/${route}`);
  });
});

test.describe('Appearance', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  const surface = (page: Page): Promise<string> =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--app-surface').trim());

  test('follows the phone, and « Moi » can force light or dark @signed-in', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await signIn(page, `etudiant.ing4@${D}`);
    await open(page, 'profile');
    const choice = current(page).getByRole('radiogroup', { name: 'Apparence' });
    await expect(choice.getByRole('radio', { name: 'Automatique' })).toHaveAttribute('aria-checked', 'true');
    expect(await surface(page)).toBe('#151d31');

    await choice.getByRole('radio', { name: 'Clair' }).click();
    await expect(page.locator('html')).toHaveClass(/theme-light/);
    expect(await surface(page)).toBe('#ffffff');

    // The choice stays on this device.
    await page.reload();
    await settle(page);
    await expect(page.locator('html')).toHaveClass(/theme-light/);

    await page.emulateMedia({ colorScheme: 'light' });
    await current(page).getByRole('radio', { name: 'Sombre' }).click();
    await expect(page.locator('html')).toHaveClass(/theme-dark/);
    expect(await surface(page)).toBe('#151d31');

    await current(page).getByRole('radio', { name: 'Automatique' }).click();
    await expect(page.locator('html')).not.toHaveClass(/theme-(light|dark)/);
    expect(await surface(page)).toBe('#ffffff');
  });

  test('printing stays light, whatever the theme @signed-in', async ({ page }) => {
    await signIn(page, `etudiant.ing4@${D}`);
    await page.evaluate(() => localStorage.setItem('challenge.theme', 'dark'));
    await page.goto('/aide');
    await settle(page);
    expect(await surface(page)).toBe('#151d31');
    await page.emulateMedia({ media: 'print' });
    expect(await surface(page)).toBe('#ffffff');
  });
});
