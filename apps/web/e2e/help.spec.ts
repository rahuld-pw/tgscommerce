import { expect, test } from '@playwright/test';
import { choosePincode, customerLogin, freshPhone, staffLogin } from './helpers';

/** Help requests (D-174): a parent asks about an order, the shop replies, the parent sees it. */
test('a parent asks for help on an order and the shop replies', async ({ page, browser }) => {
  test.setTimeout(90_000);
  await customerLogin(page, freshPhone(), '/account');
  await expect(page).toHaveURL(/\/account$/);
  await page.goto('/');
  await choosePincode(page, '560094');
  await page.goto('/p/water-bottle');
  await page
    .getByTestId('add-to-cart')
    .getByLabel(/Deliver to me/)
    .check();
  await page.getByTestId('add-to-cart').getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByTestId('cart-status')).toContainText('Added to cart');
  await page.goto('/checkout');
  const form = page.getByTestId('address-form');
  await form.getByLabel('Full name').fill('E2E Help');
  await form.getByLabel('Mobile number').fill('9876543210');
  await form.getByLabel('House / flat, street').fill('1, Test Road');
  await form.getByLabel('City').fill('Bengaluru');
  await form.getByLabel('Pincode').fill('560094');
  await form.getByRole('button', { name: 'Save address' }).click();
  await page.getByTestId('place-order').click();
  await page.getByTestId('fake-pay').click();
  await expect(page.getByTestId('order-placed')).toBeVisible();
  const orderNo = (await page.getByTestId('order-no').innerText()).replace('Order ', '');

  const card = page.getByTestId('help-card');
  await card.locator('select[name="topic"]').selectOption('late');
  await card.getByLabel('Your message').fill('When will this arrive?');
  await card.getByTestId('help-send').click();
  await expect(card.getByTestId('help-thread')).toHaveCount(1);
  await expect(card.getByTestId('help-status')).toHaveText('Waiting for the store');

  const admin = await browser.newPage();
  await staffLogin(admin, 'admin@gurukulam.test', '/admin');
  await admin.goto('/admin/help?status=open');
  const row = admin.getByTestId('help-row').filter({ hasText: orderNo });
  await row.getByRole('link').click();
  await expect(admin.getByTestId('staff-thread')).toContainText('When will this arrive?');
  await admin.getByLabel('Your reply').fill('It leaves the store today.');
  await admin.getByRole('button', { name: 'Send reply', exact: true }).click();
  await expect(admin.getByRole('status')).toContainText('Reply sent');
  await expect(admin.getByTestId('staff-help-status')).toHaveText('The store replied');
  await admin.close();

  await page.reload();
  const thread = page.getByTestId('help-thread');
  await expect(thread).toContainText('It leaves the store today.');
  await expect(page.getByTestId('help-status')).toHaveText('The store replied');
  await thread.getByRole('button', { name: 'Mark as solved' }).click();
  await expect(page.getByTestId('help-status')).toHaveText('Solved');
});
