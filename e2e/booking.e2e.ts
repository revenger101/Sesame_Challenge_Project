import { answerAlert, current, editionDocs, expect, open, signIn, test, toastText } from './fixtures';

test('a student books an expert slot and the teammate sees it @mobile @signed-in', async ({ page, otherDevice }) => {
  const before = (await editionDocs('bookings')).length;

  await signIn(page, 'etudiant.ing4@sesame.com.tn'); // team AgriSense
  await open(page, 'slots');
  const book = current(page).locator('ion-item ion-button:not([disabled])', { hasText: 'Réserver' });
  await book.first().click();
  await answerAlert(page, 'Valider', 'Modèle économique');
  expect(await toastText(page)).toMatch(/réservé/i);
  await expect(current(page).getByText('Modèle économique').first()).toBeVisible();

  await expect.poll(async () => (await editionDocs('bookings')).length).toBe(before + 1);

  // Another member of the team, on another device.
  const teammate = await otherDevice();
  await signIn(teammate, 'etudiant.lm3@sesame.com.tn');
  await open(teammate, 'slots');
  await current(teammate)
    .getByText(/Nos rendez-vous/i)
    .click();
  await expect(current(teammate).getByText('Modèle économique').first()).toBeVisible();
});
