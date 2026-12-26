import { current, expect, open, signIn, test } from './fixtures';

/** Phone navigation: four tabs per role, the avatar opens « Moi », the coordination's tools sit in « Plus ». */
test.describe('On a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('a student has four tabs and finds booking in « Moi » @signed-in', async ({ page }) => {
    await signIn(page, 'etudiant.ing4@sesame.com.tn');
    const tabs = page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link');
    await expect(tabs).toHaveText(['Accueil', 'Équipe', 'Agenda', /Messages/]);
    await expect(tabs.first()).toHaveAttribute('aria-current', 'page');

    await current(page).getByRole('link', { name: /^Moi/ }).click();
    await expect(page).toHaveURL(/\/app\/profile/);
    await expect(current(page).getByRole('link', { name: 'Rendez-vous experts' })).toBeVisible();
    await expect(current(page).getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
  });

  test('the coordination opens its tools from « Plus » @signed-in', async ({ page }) => {
    await signIn(page, 'coordination@sesame.com.tn');
    const bar = page.getByRole('navigation', { name: 'Navigation principale' });
    await expect(bar.getByRole('link')).toHaveText(['Pilotage', 'Équipes', 'Agenda', 'Plus']);

    await bar.getByRole('link', { name: 'Plus' }).click();
    await expect(page).toHaveURL(/\/app\/more/);
    await current(page).getByRole('link', { name: 'Personnes' }).click();
    await expect(page).toHaveURL(/\/app\/admin\/people/);
    // A tool opened from « Plus » keeps the tab lit.
    await expect(bar.getByRole('link', { name: 'Plus' })).toHaveAttribute('aria-current', 'page');
  });
});

test('on a computer the side menu stays and the avatar button is hidden @signed-in', async ({ page, isMobile }) => {
  test.skip(isMobile, 'computer layout only');
  await signIn(page, 'etudiant.ing4@sesame.com.tn');
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toBeHidden();
  await expect(current(page).getByRole('link', { name: /^Moi :/ })).toBeHidden();
  await page.getByRole('navigation', { name: 'Menu principal' }).getByRole('link', { name: 'Moi' }).click();
  await expect(page).toHaveURL(/\/app\/profile/);
  await open(page, 'home');
});
