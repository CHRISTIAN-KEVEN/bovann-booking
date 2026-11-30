import { test as base, expect } from '@playwright/test';

/**
 * Use this `test` in every end-to-end file instead of Playwright's: it fails a test when the page
 * logs a console error or throws, which is how "no console errors" stays checked automatically.
 *
 * A test that expects an error (for example the 401 an admin page gets before sign-in) declares it:
 *   test.use({ allowedConsoleErrors: [/status of 401/] });
 */
export const test = base.extend<{ allowedConsoleErrors: RegExp[]; failOnPageErrors: void }>({
  allowedConsoleErrors: [[], { option: true }],
  failOnPageErrors: [
    async ({ page, allowedConsoleErrors }, use) => {
      const errors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const text = msg.text();
        if (!allowedConsoleErrors.some((re) => re.test(text))) errors.push(`console: ${text}`);
      });
      page.on('pageerror', (err) => errors.push(`page error: ${err.message}`));
      await use();
      expect(errors, 'the page logged errors').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
