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

/**
 * Settings for the API when Playwright starts it. All test traffic reaches the API from one
 * address (the website's proxy), so the per-connection limits are raised; per-phone limits stay,
 * which is why the helpers use a new phone number each time. E2E_DATABASE_URL points the API at a
 * separate database, to keep test bookings out of your dev data.
 */
const inherited = Object.fromEntries(
  Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
);
const apiEnv: Record<string, string> = {
  ...inherited,
  PAYMENT_PROVIDER: 'mock',
  OTP_TRANSPORT: 'simulated',
  OTP_SECRET: process.env.OTP_SECRET ?? 'e2e-only-secret-not-used-anywhere-else',
  HOLD_RATE_LIMIT_PER_MIN: '1000',
  LOOKUP_RATE_LIMIT_PER_MIN: '1000',
  ADMIN_LOGIN_RATE_LIMIT_PER_MIN: '1000',
  OTP_RATE_LIMIT_PER_HOUR: '10000',
  ...(process.env.E2E_DATABASE_URL ? { DATABASE_URL: process.env.E2E_DATABASE_URL } : {}),
};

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
      // A build, not `dev`: the dev server restarts while it compiles and drops early requests.
      command:
        process.env.E2E_API_CMD ??
        'pnpm --filter @bovann/api build && node --env-file-if-exists=apps/api/.env apps/api/dist/main.js',
      cwd: '..',
      url: `${API}/health/ready`,
      env: apiEnv,
      // Reusing a running API keeps ITS settings: start it with the values above (see CLAUDE.md).
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      // A production build, as in CI: dev mode doesn't prefetch links and hid a real bug once.
      command:
        process.env.E2E_WEB_CMD ??
        [
          'NEXT_PUBLIC_PAYMENT_SIMULATION=true pnpm --filter @bovann/web build',
          'rm -rf apps/web/.next/standalone/apps/web/.next/static',
          'cp -r apps/web/.next/static apps/web/.next/standalone/apps/web/.next/static',
          'node apps/web/.next/standalone/apps/web/server.js',
        ].join(' && '),
      cwd: '..',
      url: WEB,
      // A website already running (e.g. `pnpm dev:web`) is reused as is: dev mode differs from CI.
      reuseExistingServer: !process.env.CI,
      timeout: 300_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
