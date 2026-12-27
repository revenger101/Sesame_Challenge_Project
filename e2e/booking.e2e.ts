import { current, editionDocs, expect, open, signIn, test, toastText } from './fixtures';

test('a student books an expert slot and the teammate sees it @mobile @signed-in', async ({ page, otherDevice }) => {
  const before = (await editionDocs('bookings')).length;
  const notices = async () => (await editionDocs('notificationQueue', true)).filter((n) => n['kind'] === 'booking');
  const noticesBefore = (await notices()).length;

  await signIn(page, 'etudiant.ing4@sesame.com.tn'); // team AgriSense
  await open(page, 'slots');
  // Slots that cannot be booked say why and have no button: the first button is bookable.
  const book = current(page).getByRole('button', { name: /^Réserver .+ à \d\d:\d\d$/ });
  // On a phone the page shows one day at a time, and the sample slots move with today's
  // date: some days have only slots in conflict. Pick the first day with a bookable one.
  const days = current(page).getByRole('button', { name: /^\p{L}+\. \d+ \d+ libres?$/u });
  await expect(book.or(days).first()).toBeVisible();
  for (let i = 0, n = await days.count(); i < n && (await book.count()) === 0; i++) {
    await days.nth(i).click();
    await page.waitForTimeout(300);
  }
  await book.first().click();
  const sheet = page.locator('ion-modal.ds-sheet');
  await sheet.getByRole('button', { name: 'Business model' }).click();
  await sheet.locator('ion-textarea textarea').fill('Modèle économique');
  await sheet.getByRole('button', { name: 'Confirmer la réservation' }).click();
  expect(await toastText(page)).toMatch(/réservé/i);
  await expect(current(page).getByText('Modèle économique').first()).toBeVisible();

  await expect.poll(async () => (await editionDocs('bookings')).length).toBe(before + 1);
  // The expert and the team are told (the security rules check who may be).
  await expect.poll(async () => (await notices()).length).toBe(noticesBefore + 1);

  // Another member of the team, on another device.
  const teammate = await otherDevice();
  await signIn(teammate, 'etudiant.lm3@sesame.com.tn');
  await open(teammate, 'slots');
  await current(teammate)
    .getByText(/Nos rendez-vous/i)
    .click();
  await expect(current(teammate).getByText('Modèle économique').first()).toBeVisible();
});
