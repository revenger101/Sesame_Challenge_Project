import type { Locator } from '@playwright/test';

import { answerAlert, current, editionDoc, editionDocs, expect, open, signIn, test, toastText } from './fixtures';

/** Types a score in a − / + stepper; the value is taken when the field loses focus. */
async function score(input: Locator, value: string): Promise<void> {
  await input.fill(value);
  await input.blur();
}

test('a jury member grades a team and validates: the grades are locked', async ({ page }) => {
  const evaluations = await editionDocs('evaluations');
  const target = evaluations.find(
    (e) => e['evaluatorEmail'] === 'jury1@sesame.com.tn' && e['stage'] === 'jury' && e['status'] === 'todo',
  )!;
  expect(target, 'a jury evaluation to do in the sample edition').toBeTruthy();
  const members = Object.keys(target['members'] as Record<string, unknown>);

  await signIn(page, 'jury1@sesame.com.tn');
  await open(page, `evaluations/${target.id}`);
  const form = current(page);
  const validate = form.locator('ion-footer ion-button', { hasText: /^\s*Valider/ });
  const steppers = form.locator('.ds-stepper input');

  await expect(validate).toHaveAttribute('disabled', /.*/);

  // Groupe: the optional criterion is not applicable; every other score is filled.
  await form.getByRole('button', { name: 'Non applicable' }).click();
  const groupCriteria = 7;
  await expect(steppers).toHaveCount(groupCriteria);
  for (let i = 0; i < groupCriteria; i++) await score(steppers.nth(i), '16');
  await expect(form.locator('ion-footer')).toContainText(/Note de groupe \(provisoire\)\s*16/);

  // Individuel: one student at a time, « Suivant » moves on.
  await form.getByRole('tab', { name: /^Individuel/ }).click();
  for (const _ of members) {
    await expect(steppers).toHaveCount(3);
    for (const [i, v] of ['12', '14', '10'].entries()) await score(steppers.nth(i), v);
    // group 16, individual mean 12 → stage grade 0.6 × 16 + 0.4 × 12 = 14.4
    await expect(form.getByText(/Note de l’étape : 14[,.]4/)).toBeVisible();
    await form.locator('ion-footer ion-button', { hasText: 'Suivant' }).click();
  }

  // Remarques, then validation.
  await expect(form.getByRole('tab', { name: 'Remarques' })).toHaveAttribute('aria-selected', 'true');
  await expect(form.locator('ion-footer')).toContainText('Tout est rempli');
  await expect(validate).not.toHaveAttribute('disabled', /.*/);
  await validate.click();
  await answerAlert(page, 'Valider');
  expect(await toastText(page)).toMatch(/validée/i);

  await expect
    .poll(async () => {
      const saved = await editionDoc(`evaluations/${target.id}`);
      return `${String(saved['status'])} ${String(saved['locked'])}`;
    })
    .toBe('done true');

  // A validated grid shows its summary, with nothing left to edit.
  await open(page, `evaluations/${target.id}`);
  await expect(current(page).getByText(/verrouillée/)).toBeVisible();
  await expect(
    current(page)
      .getByText(/Note de l’étape : 14[,.]4/)
      .first(),
  ).toBeVisible();
  await expect(current(page).locator('.ds-stepper input')).toHaveCount(0);
});
