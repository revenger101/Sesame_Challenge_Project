import { answerAlert, current, editionDoc, editionDocs, expect, open, signIn, test, toastText } from './fixtures';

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
  const scores = form.locator('ion-input.score-input input');
  const validate = form.locator('ion-button', { hasText: /^\s*Valider/ });

  await expect(validate).toHaveAttribute('disabled', /.*/);

  // The optional criterion is not applicable; every other score is filled.
  await form.locator('ion-checkbox', { hasText: 'N/A' }).click();
  const groupCriteria = 7;
  await expect(scores).toHaveCount(groupCriteria + 3 * members.length);
  const count = await scores.count();
  for (let i = 0; i < count; i++) {
    await scores.nth(i).fill(i < groupCriteria ? '16' : ['12', '14', '10'][(i - groupCriteria) % 3]);
  }
  // group 16, individual mean 12 → stage grade 0.6 × 16 + 0.4 × 12 = 14.4
  await expect(form.getByText(/Note de groupe : 16/)).toBeVisible();
  await expect(form.getByText(/Note de l’étape : 14[,.]4/).first()).toBeVisible();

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

  await open(page, `evaluations/${target.id}`);
  expect(
    await current(page)
      .locator('ion-input.score-input input')
      .first()
      .evaluate((i) => (i as HTMLInputElement).readOnly),
  ).toBe(true);
});
