import { expect, test } from '@playwright/test';
import { openFirstAvailableDay, testPhone } from '../support/booking';

// The main customer journey, from the home page to a confirmed booking paid by simulation.
test('a customer books a slot in the studio and pays by Mobile Money', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Passez en direct.');

  await page.getByRole('button', { name: /En studio/ }).click();
  await expect(page.getByRole('heading', { name: 'Choisissez une date' })).toBeVisible();
  await openFirstAvailableDay(page);

  // "· disponible", not just "disponible": that also matches "Indisponible".
  const slot = page.getByRole('checkbox', { name: /· disponible/ }).first();
  await slot.check();
  await page.getByRole('button', { name: 'Continuer' }).click();

  await expect(page.getByRole('heading', { name: 'Vos informations' })).toBeVisible();
  await page.getByLabel('Nom complet').fill('Afi Test');
  await page.getByLabel('Téléphone (WhatsApp)').fill(testPhone());
  await page.getByLabel('Nom de l’entreprise').fill('Boutique Test');
  await page.getByLabel('Secteur d’activité').selectOption({ index: 1 });
  await page.getByRole('checkbox', { name: /J’accepte les/ }).check();
  await page.getByRole('button', { name: 'Passer au paiement' }).click();

  await expect(page.getByText('Moyen de paiement')).toBeVisible();
  await page.getByRole('button', { name: /^Payer / }).click();

  await expect(page.getByText('Validez le paiement sur votre téléphone')).toBeVisible();
  await page.getByRole('button', { name: 'Simuler un paiement réussi' }).click();

  await expect(page.getByRole('heading', { name: 'Réservation confirmée' })).toBeVisible();
  await expect(page.getByText(/BOV-\d{4}-[A-Z0-9]{5}/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Télécharger le reçu (PDF)' })).toBeVisible();
});

test('the home page is available in English', async ({ page }) => {
  await page.goto('/en');
  await expect(page.getByRole('button', { name: /In the studio|In studio/ })).toBeVisible();
});
