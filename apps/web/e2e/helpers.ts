import { expect, type Page } from '@playwright/test';
import { createDb, sql } from '@gk/db';

/**
 * The whole suite sends more login codes from one address than the per-IP limit (20 an hour)
 * allows, so clear the test addresses' counter (loopback, and the 198.51.100.x documentation
 * range the projects send as X-Real-IP) before each customer login. Per-phone limits stay.
 */
async function clearLoopbackOtpLimit() {
  if (!process.env.DATABASE_URL) return;
  const h = createDb(process.env.DATABASE_URL, { max: 1 });
  try {
    await h.db.execute(
      sql`delete from rate_limits
           where key in ('otp:ip:127.0.0.1', 'otp:ip:::1', 'otp:ip:::ffff:127.0.0.1')
              or key like 'otp:ip:198.51.100.%'`,
    );
  } finally {
    await h.close();
  }
}

export const PASSWORD = process.env.SEED_STAFF_PASSWORD ?? 'PenPencil@2026';

export async function staffLogin(page: Page, email: string, next = '/account') {
  await page.goto(`/staff/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/]/g, '\\/')}$`));
}

/** Click a link in the staff panel nav; on phones it sits in the slide-out menu. */
export async function panelLink(page: Page, name: string) {
  const menu = page.getByRole('button', { name: 'Open menu' });
  if (await menu.isVisible()) await menu.click();
  await page
    .locator('nav')
    .getByRole('link', { name, exact: true })
    .locator('visible=true')
    .first()
    .click();
}

export async function choosePincode(page: Page, pincode: string) {
  await page.getByTestId('location-chip').click();
  await page.getByLabel('Pincode').fill(pincode);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByTestId('location-chip')).toContainText(pincode);
}

export const unique = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

/** A fresh customer number per run (OTP requests are rate-limited per phone). */
export const freshPhone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

/** Phone OTP login with the fake provider; lands on `next`. */
export async function customerLogin(page: Page, phone: string, next?: string) {
  await clearLoopbackOtpLimit();
  if (next) await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await page.getByLabel('Enter the 6-digit OTP').fill(process.env.FAKE_OTP_CODE ?? '123456');
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  // Wait for the redirect, so the next step doesn't act on the login page as it leaves.
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.waitForLoadState('networkidle');
}

/** Log out from the storefront header; on phones the button lives in the slide-in menu. */
export async function logout(page: Page) {
  const menu = page.getByTestId('menu-button');
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button', { name: 'Log out' }).locator('visible=true').first().click();
}
