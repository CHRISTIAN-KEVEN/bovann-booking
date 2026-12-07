import { execFileSync } from 'node:child_process';
import type { APIRequestContext } from '@playwright/test';

/**
 * Accounts for end-to-end tests, created through the real API (and the admin:create command for
 * the first administrator), never by writing to the database. Every request goes through the
 * website's address, so the session cookies land in the browser context that made them.
 *
 * Phone numbers and emails are unique per run: the API limits codes per phone and keeps accounts.
 */
const ADMIN = { 'X-Bovann-Admin': '1' };
const SELLER = { 'X-Bovann-Seller': '1' };
const run = Date.now().toString(36);
let counter = 0;
const unique = () => `${run}${(counter++).toString(36)}`;

/** A Togolese number in E.164, different on each call. */
export function uniquePhone(): string {
  const digits =
    String(Date.now() % 1_000_000).padStart(6, '0') + String(counter++ % 100).padStart(2, '0');
  return `+2289${digits.slice(-7)}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- API answers, checked by use
async function ok(res: Awaited<ReturnType<APIRequestContext['post']>>, what: string): Promise<any> {
  if (!res.ok()) throw new Error(`${what}: HTTP ${res.status()} ${await res.text()}`);
  return res.json().catch(() => ({}));
}

/**
 * A new administrator (OWNER), signed in on `request` (a page's or a context's `request`).
 * Created with `admin:create` (temporary password), then the password is changed as the site
 * requires at first sign-in.
 */
export async function signInAsOwner(request: APIRequestContext): Promise<{ email: string }> {
  const email = `owner-${unique()}@e2e.invalid`;
  const out = execFileSync(
    'pnpm',
    [
      '--silent',
      '--filter',
      '@bovann/api',
      'admin:create',
      '--email',
      email,
      '--name',
      'E2E Owner',
    ],
    {
      cwd: new URL('../..', import.meta.url),
      encoding: 'utf8',
      // Same database as the API under test (playwright.config.ts): with E2E_DATABASE_URL the
      // administrator was created in the development database and could not sign in.
      env: {
        ...process.env,
        ...(process.env.E2E_DATABASE_URL ? { DATABASE_URL: process.env.E2E_DATABASE_URL } : {}),
      },
    },
  );
  const temporary = out.match(/Temporary password[^:]*:\s*(\S+)/)?.[1];
  if (!temporary) throw new Error(`admin:create gave no temporary password:\n${out}`);
  await ok(
    await request.post('/api/v1/admin/auth/login', {
      headers: ADMIN,
      data: { email, password: temporary },
    }),
    'owner sign-in',
  );
  await ok(
    await request.post('/api/v1/admin/auth/password', {
      headers: ADMIN,
      data: { currentPassword: temporary, newPassword: `E2e-${unique()}-Passw0rd!` },
    }),
    'owner password change',
  );
  return { email };
}

/** A seller signed in on `request` with a code (simulated sending shows the code). */
export async function signInAsSeller(
  request: APIRequestContext,
  phone = uniquePhone(),
): Promise<{ id: number; phone: string }> {
  const sent = await ok(
    await request.post('/api/v1/seller/auth/code', {
      headers: SELLER,
      data: { phone, channel: 'WHATSAPP' },
    }),
    'seller code',
  );
  if (!sent.devCode) throw new Error('No devCode: the API must run with OTP_TRANSPORT=simulated');
  return ok(
    await request.post('/api/v1/seller/auth/verify', {
      headers: SELLER,
      data: { phone, code: sent.devCode },
    }),
    'seller sign-in',
  );
}

/** As an administrator: give a seller an annual pass (as staff do after a cash payment). */
export async function grantPass(owner: APIRequestContext, sellerId: number): Promise<void> {
  await ok(
    await owner.post(`/api/v1/admin/sellers/${sellerId}/pass`, {
      headers: ADMIN,
      data: { plan: 'YEAR', note: 'e2e' },
    }),
    'grant pass',
  );
}

/**
 * As an administrator: open review every day from 00:00 to 23:59 (Lomé), so posting doesn't
 * depend on the time the test runs. Returns the previous hours, to restore afterwards.
 */
export async function openReviewAllDay(owner: APIRequestContext): Promise<unknown> {
  const before = await ok(
    await owner.get('/api/v1/admin/review-hours', { headers: ADMIN }),
    'review hours',
  );
  const periods = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
    weekday,
    opensAt: '00:00',
    closesAt: '23:59',
  }));
  await ok(
    await owner.put('/api/v1/admin/review-hours', { headers: ADMIN, data: { periods } }),
    'open review',
  );
  return before;
}

export async function restoreReviewHours(
  owner: APIRequestContext,
  previous: unknown,
): Promise<void> {
  await ok(
    await owner.put('/api/v1/admin/review-hours', { headers: ADMIN, data: previous }),
    'restore review hours',
  );
}
