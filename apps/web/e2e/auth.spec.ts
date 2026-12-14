import { expect, test, type Page } from '@playwright/test';

const PASSWORD = process.env.SEED_STAFF_PASSWORD ?? 'Gurukulam@2026';

async function staffLogin(page: Page, email: string, next = '/account') {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByRole('tab', { name: 'Staff login' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('home page lists seeded categories', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Gurukulam Store', level: 1 })).toBeVisible();
  await expect(page.getByText('Educational Kits')).toBeVisible();
});

test('customer logs in with phone OTP and logs out', async ({ page }) => {
  // A fresh number per run: OTP requests are rate-limited per phone.
  const phone = `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
  await page.goto('/login');
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await expect(page.getByText(`OTP sent to +91${phone}`)).toBeVisible();
  await page.getByLabel('Enter the 6-digit OTP').fill('000000');
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page.locator('#otp-error')).toHaveText('That OTP is incorrect or expired');
  await page.getByLabel('Enter the 6-digit OTP').fill('123456');
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(`+91${phone}`)).toBeVisible();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('link', { name: 'Log in' })).toBeVisible();
});

test('panel routes redirect anonymous users to login', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);
});

test('store staff only see their own store', async ({ page }) => {
  await staffLogin(page, 'staff.gk-mys@gurukulam.test', '/store');
  await expect(page).toHaveURL(/\/store$/);
  const cards = page.getByTestId('store-card');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Mysuru');
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/forbidden$/);
});

test('admins can open the admin dashboard and see every store', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await page.goto('/store');
  await expect(page.getByTestId('store-card')).toHaveCount(4);
});

test('wrong staff password shows an error', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('tab', { name: 'Staff login' }).click();
  await page.getByLabel('Email').fill('admin@gurukulam.test');
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#pw-error')).toHaveText('Incorrect email or password');
});
