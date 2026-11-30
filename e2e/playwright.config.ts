import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests, run against a real API (simulated payments and codes) and website.
 *
 * - journeys/:   regression tests of existing flows; anyone may update them.
 * - acceptance/: tests written from an approved spec before the code (docs/PLAN.md); locked.
 *
 * Servers: reused if already running on :3001 and :3000 (`pnpm dev:api`, `pnpm dev:web`),
 * otherwise started with E2E_API_CMD / E2E_WEB_CMD (CI uses the production builds).
 * The website must be built with NEXT_PUBLIC_PAYMENT_SIMULATION=true.
 */
const WEB = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const API = process.env.E2E_API_URL ?? 'http://localhost:3001';
const chromeChannel = process.env.E2E_CHROME_CHANNEL; // e.g. "chrome" to use an installed Chrome

const browser = {
  ...devices['Desktop Chrome'],
  ...(chromeChannel ? { channel: chromeChannel } : {}),
};

export default defineConfig({
  testDir: '.',
  testMatch: ['journeys/**/*.spec.ts', 'acceptance/**/*.spec.ts'],
  fullyParallel: false, // one shared database: bookings and limits would collide
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
    : [['list']],
  use: {
    baseURL: WEB,
    locale: 'fr-FR',
    timezoneId: 'Africa/Lome',
    trace: 'retain-on-failure',
    // Every test leaves a screenshot, so Keven can check the screens at checkpoint 2.
    screenshot: 'on',
  },
  projects: [
    { name: 'phone', use: { ...browser, viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: 'desktop', use: { ...browser, viewport: { width: 1440, height: 900 } } },
  ],
  webServer: [
    {
      command: process.env.E2E_API_CMD ?? 'pnpm --filter @bovann/api dev',
      cwd: '..',
      url: `${API}/health/ready`,
      reuseExistingServer: true,
      timeout: 180_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command:
        process.env.E2E_WEB_CMD ??
        'NEXT_PUBLIC_PAYMENT_SIMULATION=true pnpm --filter @bovann/web dev',
      cwd: '..',
      url: WEB,
      reuseExistingServer: true,
      timeout: 180_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
