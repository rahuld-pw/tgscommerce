import { expect, test } from '@playwright/test';
import { PASSWORD, staffLogin, unique } from './helpers';

const CODE = process.env.FAKE_OTP_CODE ?? '123456';

test('customers sign up with an emailed code and a student', async ({ page }) => {
  const email = `e2e.signup.${unique()}@example.com`;
  await page.goto('/login');
  await page.getByRole('link', { name: 'Create an account' }).first().click();
  await expect(page).toHaveURL(/\/signup/);
  const form = page.getByTestId('signup-form');
  await form.getByLabel('Your name').fill('Asha Rao');
  await form.getByLabel('Email').fill(email);
  await form.getByLabel('Student name').fill('Kavya Rao');
  await form.getByLabel('School').selectOption({ index: 1 });
  await form.getByLabel('Class').selectOption({ index: 3 });
  await form.getByRole('button', { name: 'Email me a code' }).click();
  // The terms box is required: the browser keeps us on step one.
  await expect(page.getByLabel('Enter the 6-digit OTP')).toHaveCount(0);
  await form.getByRole('checkbox').check();
  await form.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Enter the 6-digit OTP').fill(CODE);
  await page.getByRole('button', { name: 'Verify and create account' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByTestId('account-details').getByText(email)).toBeVisible();
});

test('admins add a staff account and give it a store role', async ({ browser, page }) => {
  const email = `e2e.staff.${unique()}@example.com`;
  await staffLogin(page, 'admin@gurukulam.test', '/admin/users');
  await page.getByLabel('Full name').fill('Test Staffer');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password (12+ characters)').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/admin\/users\/[0-9a-f-]+\?created=1$/);
  await page.getByRole('radio', { name: /^Staff/ }).check();
  await page.getByLabel('Location', { exact: true }).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Give role' }).click();
  await expect(page.getByTestId('user-roles')).toContainText('Staff');

  const ctx = await browser.newContext();
  const staff = await ctx.newPage();
  await staffLogin(staff, email, '/store');
  await expect(staff.getByTestId('store-card')).toHaveCount(1);
  await ctx.close();

  await page.getByTestId('user-roles').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('user-roles')).toContainText('No staff roles');
});

test('admins edit footer text and policies', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes shop-wide content');
  const marker = `Shipping note ${unique()}`;
  await staffLogin(page, 'admin@gurukulam.test', '/admin/content');
  await page.getByLabel('Footer text').fill(`Books and uniforms for every class. ${marker}`);
  await page.getByLabel('Shipping and delivery policy').fill(`## Delivery\n\n${marker}`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Site content saved')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('footer')).toContainText(marker);
  await page.locator('footer').getByRole('link', { name: 'Shipping and delivery policy' }).click();
  await expect(page.getByTestId('custom-policy')).toContainText(marker);
});
