import { expect, test } from '../support/test';

test('visitors see the live wall and the way to post a live', async ({ page }) => {
  await page.goto('/en-direct');
  await expect(page.getByRole('link', { name: /Publier mon live/ }).first()).toBeVisible();
});

test.describe('signed out', () => {
  // The page first asks whether a seller is signed in; the API answers 401, which the browser logs.
  test.use({ allowedConsoleErrors: [/status of 401/] });

  test('the seller sign-in page opens', async ({ page }) => {
    await page.goto('/vendeur/connexion');
    await expect(page.getByRole('heading', { name: 'Votre numéro de téléphone' })).toBeVisible();
  });
});
