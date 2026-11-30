import { expect, type Page } from '@playwright/test';

/**
 * Opens the first day with free slots, from the date step. Moves to the next months if the
 * current one has nothing left (late in the day, end of month, closures).
 */
export async function openFirstAvailableDay(page: Page): Promise<void> {
  for (let month = 0; month < 3; month++) {
    const days = page.getByRole('group', { name: /^Jours de / });
    await expect(days.getByRole('button').first()).toBeVisible();
    const open = days.getByRole('button', { name: /, (disponible|presque complet)$/ });
    if ((await open.count()) > 0) {
      await open.first().click();
      return;
    }
    const current = await days.getAttribute('aria-label');
    await page.getByRole('button', { name: 'Mois suivant' }).click();
    // Wait for the next month's days, not the previous month's still on screen.
    await expect(page.getByRole('group', { name: /^Jours de / })).not.toHaveAttribute(
      'aria-label',
      current ?? '',
    );
  }
  throw new Error('No day with free slots in the next three months');
}

/** A Togolese mobile number that is unique enough per run (one unpaid hold per phone). */
export function testPhone(): string {
  const n = String(Date.now() % 1_000_000).padStart(6, '0');
  return `90 ${n.slice(0, 2)} ${n.slice(2, 4)} ${n.slice(4, 6)}`;
}
