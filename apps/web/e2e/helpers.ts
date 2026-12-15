import { expect, type Page } from '@playwright/test';

export const PASSWORD = process.env.SEED_STAFF_PASSWORD ?? 'Gurukulam@2026';

export async function staffLogin(page: Page, email: string, next = '/account') {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByRole('tab', { name: 'Staff login' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`${next.replace(/[/]/g, '\\/')}$`));
}

export async function choosePincode(page: Page, pincode: string) {
  await page.getByTestId('location-chip').click();
  await page.getByLabel('Pincode').fill(pincode);
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByTestId('location-chip')).toContainText(pincode);
}

export const unique = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

/** A fresh customer number per run (OTP requests are rate-limited per phone). */
export const freshPhone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

/** Phone OTP login with the fake provider; lands on `next`. */
export async function customerLogin(page: Page, phone: string, next?: string) {
  if (next) await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await page.getByLabel('Enter the 6-digit OTP').fill(process.env.FAKE_OTP_CODE ?? '123456');
  await page.getByRole('button', { name: 'Verify and continue' }).click();
}
