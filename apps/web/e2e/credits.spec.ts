import { expect, test } from '@playwright/test';
import { choosePincode, customerLogin, freshPhone, staffLogin } from './helpers';

/**
 * Gift cards (D-158): an admin issues a card, a parent pays a pickup order with it (no online
 * payment needed), and the balance goes down. Uniforms carry no seeded offers.
 */
test('issue a gift card and pay a whole order with it', async ({ browser }) => {
  const admin = await browser.newPage();
  await staffLogin(admin, 'admin@gurukulam.test', '/admin/credits');
  await admin.getByLabel('Amount (₹)').fill('1000');
  await admin.getByLabel('Note (who it is for, why)').fill('E2E gift');
  await admin.getByRole('button', { name: 'Issue' }).click();
  await expect(admin).toHaveURL(/\/admin\/credits\/[0-9a-f-]{36}\?new=1$/);
  const code = (await admin.getByTestId('credit-code').innerText()).trim();
  expect(code).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  await expect(admin.getByTestId('credit-balance')).toHaveText('₹1,000');

  const page = await browser.newPage();
  await customerLogin(page, freshPhone(), '/');
  await choosePincode(page, '560094');
  await page.goto('/p/uniform-shirt');
  await page
    .getByTestId('add-to-cart')
    .getByLabel(/Pickup at Gurukulam School, Bengaluru North/)
    .check();
  await page.getByTestId('add-to-cart').getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByTestId('cart-status')).toContainText('Added to cart');
  await page.goto('/checkout');
  await page.getByTestId('credit-code').fill('ABCD-ABCD-ABCD-ABCD');
  await page.getByTestId('credit-check').click();
  await expect(page.getByTestId('credit-problem')).toContainText('not valid');
  await page.getByTestId('credit-code').fill(code.toLowerCase());
  await page.getByTestId('credit-check').click();
  await expect(page.getByTestId('credit-balance')).toHaveText('Balance ₹1,000');
  await page.getByTestId('place-order').click();
  await expect(page).toHaveURL(/\/orders\/GK-\d{6}-\d{5}\?placed=1$/);
  await expect(page.getByTestId('order-total')).toHaveText('₹350');
  await expect(page.getByTestId('order-credit')).toContainText('₹350');

  await admin.reload();
  await expect(admin.getByTestId('credit-balance')).toHaveText('₹650');
  await expect(admin.getByTestId('credit-moves')).toContainText('Used at checkout');
  await admin.close();
  await page.close();
});
