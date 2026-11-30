import {
  grantPass,
  openReviewAllDay,
  restoreReviewHours,
  signInAsOwner,
  signInAsSeller,
} from '../support/accounts';
import { expect, test } from '../support/test';

// A seller with a pass posts a live; staff approve it; it shows on the wall.
test('a seller with a pass posts a live and staff approve it', async ({ page, browser }) => {
  const staff = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const staffPage = await staff.newPage();
  await signInAsOwner(staff.request);
  const previousHours = await openReviewAllDay(staff.request);

  try {
    const seller = await signInAsSeller(page.request);
    await grantPass(staff.request, seller.id);
    const run = Date.now().toString(36);
    const name = `Boutique E2E ${run}`;

    await page.goto('/en-direct/publier');
    await page.getByLabel('Lien du live').fill(`https://www.tiktok.com/@e2e${run}/live`);
    await page.getByRole('button', { name: /Continuer/ }).click();

    await expect(page.getByRole('group', { name: 'Vous êtes dans quel pays ?' })).toBeVisible();
    await page.getByRole('button', { name: 'Togo' }).click();

    const categories = page.getByRole('group', { name: /Vous vendez quoi/ });
    await categories.getByRole('button').first().click();

    await page.getByRole('button', { name: '2 h' }).click();
    await page.getByLabel('Votre nom').fill(name);
    await page.getByRole('button', { name: 'Envoyer' }).click();
    await expect(page.getByRole('heading', { name: 'C’est envoyé !' })).toBeVisible();

    await staffPage.goto('/admin/lives');
    const request = staffPage
      .getByText(name, { exact: true })
      .locator('xpath=ancestor::*[.//button[normalize-space()="Approuver"]][1]');
    await request.getByRole('button', { name: 'Approuver' }).click();

    // The seller's screen follows the request by itself (it asks every 10 s).
    await expect(page.getByRole('heading', { name: 'Votre live est en ligne !' })).toBeVisible({
      timeout: 30_000,
    });
    await page.goto('/en-direct');
    await expect(page.getByText(name).first()).toBeVisible();
  } finally {
    await restoreReviewHours(staff.request, previousHours);
    await staff.close();
  }
});
