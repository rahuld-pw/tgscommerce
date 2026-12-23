import { expect, test } from '@playwright/test';
import { choosePincode, customerLogin, freshPhone } from './helpers';

/**
 * Payment links (D-156): a pay-at-store pickup is paid online from its link (fake provider); the
 * order page then has nothing left to pay. Uniforms carry no seeded offers.
 */
test('pay a pay-at-store pickup online from its link', async ({ page }) => {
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
  await page
    .getByLabel(/Pay at the store/)
    .first()
    .check();
  await page.getByTestId('place-order').click();
  await expect(page).toHaveURL(/\/orders\/GK-\d{6}-\d{5}/);
  const orderUrl = page.url();

  const pay = page.getByTestId('pay-online');
  await expect(pay).toContainText('Pay ₹350');
  await pay.getByRole('button', { name: 'Pay online now' }).click();
  await expect(page).toHaveURL(/\/pay\/[A-Za-z0-9_-]{20,40}$/);
  const link = page.url();
  await expect(page.getByTestId('link-amount')).toHaveText('₹350');
  await page.getByTestId('fake-link-pay').click();
  await expect(page.getByTestId('link-paid')).toBeVisible();

  // Anyone with the link sees it paid; the order owes nothing more.
  const other = await page.context().browser()!.newPage();
  await other.goto(link);
  await expect(other.getByTestId('link-paid')).toBeVisible();
  await expect(other.getByTestId('fake-link-pay')).toHaveCount(0);
  await other.close();
  await page.goto(orderUrl);
  await expect(page.getByTestId('pay-online')).toHaveCount(0);
});
