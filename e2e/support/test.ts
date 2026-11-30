import { test as base, expect } from '@playwright/test';

/**
 * Use this `test` in every end-to-end file instead of Playwright's: it fails a test when the page
 * logs a console error or throws, which is how "no console errors" stays checked automatically.
 *
 * A test that expects an error (for example the 401 an admin page gets before sign-in) declares it:
 *   test.use({ allowedConsoleErrors: [/status of 401/] });
 *
 * One known bug is tolerated everywhere, narrowly: Next.js link *prefetch* requests for
 * pre-rendered pages can answer 404 behind our language routing (docs/progress.md, known issues).
 * Navigation still works. Only failed requests carrying the `next-router-prefetch` header are
 * excused, each excusing one "Failed to load resource" message; any other failure still fails.
 */
export const test = base.extend<{ allowedConsoleErrors: RegExp[]; failOnPageErrors: void }>({
  allowedConsoleErrors: [[], { option: true }],
  failOnPageErrors: [
    async ({ page, allowedConsoleErrors }, use, testInfo) => {
      const errors: string[] = [];
      let loadFailures = 0; // "Failed to load resource" console messages
      const failed: string[] = [];
      const prefetchFailures: string[] = [];
      page.on('response', (res) => {
        if (res.status() < 400) return;
        const line = `${res.status()} ${res.request().method()} ${res.url()}`;
        if (res.request().headers()['next-router-prefetch'] === '1') prefetchFailures.push(line);
        else failed.push(line);
      });
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const text = msg.text();
        if (allowedConsoleErrors.some((re) => re.test(text))) return;
        if (text.startsWith('Failed to load resource')) loadFailures++;
        else errors.push(`console: ${text}`);
      });
      page.on('pageerror', (err) => errors.push(`page error: ${err.message}`));

      await use();

      const unexplained = loadFailures - prefetchFailures.length;
      for (let i = 0; i < unexplained; i++) errors.push('console: Failed to load resource');
      if (prefetchFailures.length) {
        testInfo.annotations.push({
          type: 'known issue: prefetch 404',
          description: prefetchFailures.join(', '),
        });
      }
      const details = failed.length ? ` (failed requests: ${failed.join(', ')})` : '';
      expect(errors, `the page logged errors${details}`).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
