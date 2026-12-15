import { current, expect, expectIssues, open, signIn, test } from './fixtures';

test.describe('Without an account', () => {
  test('the sign-in page links to the privacy page @mobile', async ({ page }) => {
    await page.goto('/auth/login');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByRole('link', { name: 'Confidentialité' }).click();

    await expect(page).toHaveURL(/\/confidentialite$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Confidentialité' })).toBeVisible();
    for (const title of ['Les données utilisées', 'Qui peut les voir', 'Combien de temps', 'Vos droits']) {
      await expect(page.getByRole('heading', { level: 2, name: title })).toBeAttached();
    }
  });

  test('the install help is public @mobile', async ({ page }) => {
    await page.goto('/installer');
    await expect(page.getByRole('heading', { level: 1, name: 'Installer l’application' })).toBeVisible();
  });

  test('the help is public, with one guide per audience @mobile', async ({ page }) => {
    await page.goto('/auth/login');
    await page.getByRole('link', { name: 'Aide' }).click();
    await expect(page).toHaveURL(/\/aide$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Premiers pas' })).toBeVisible();

    await page.getByRole('link', { name: 'Étudiants' }).click();
    await expect(page).toHaveURL(/\/aide\?guide=etudiant$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Guide de l’étudiant' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: /Réserver un rendez-vous/ })).toBeAttached();
  });

  test('the app sends a signed-out visitor to the sign-in page', async ({ page }) => {
    await page.goto('/app/admin/people');
    await expect(page).toHaveURL(/\/auth\/login/);
  });

  test('a wrong password is explained', async ({ page, issues }) => {
    await page.goto('/auth/login');
    await page.locator('ion-input[name=email] input').fill('etudiant.ing4@sesame.com.tn');
    await page.locator('ion-input[name=password] input').fill('pas-le-bon-mot-de-passe');
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByText(/E-mail ou mot de passe incorrect/)).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login/);
    expectIssues(issues, /status of 400/);
  });
});

test('a student signs in, sees the team and signs out @mobile @signed-in', async ({ page }) => {
  await signIn(page, 'etudiant.ing4@sesame.com.tn');
  await expect(page).toHaveURL(/\/app\/home/);

  await open(page, 'team');
  await expect(current(page).getByText('AgriSense').first()).toBeVisible();

  // The help opens on the guide of the person's role.
  await page.goto('/aide');
  await expect(page.getByRole('heading', { level: 2, name: 'Guide de l’étudiant' })).toBeVisible();

  await open(page, 'profile');
  await current(page).getByRole('button', { name: 'Se déconnecter' }).click();
  await page.locator('ion-alert button', { hasText: 'Déconnexion' }).click();
  await expect(page).toHaveURL(/\/auth\/login/);
});
