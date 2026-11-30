import { expect, test } from '@playwright/test';

test('visitors see the live wall and the way to post a live', async ({ page }) => {
  await page.goto('/en-direct');
  await expect(page.getByRole('link', { name: /Publier mon live/ }).first()).toBeVisible();
});

test('the seller sign-in page opens', async ({ page }) => {
  await page.goto('/vendeur/connexion');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});
