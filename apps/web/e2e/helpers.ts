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
