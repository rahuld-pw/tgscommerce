import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { choosePincode, customerLogin, freshPhone } from './helpers';

/** Size guide (D-172): a shirt bought ten months ago suggests one size up next time. */
test('the product page suggests a size from past orders', async ({ page }) => {
  test.setTimeout(90_000);
  await customerLogin(page, freshPhone(), '/account');
  await expect(page).toHaveURL(/\/account$/);
  await page.goto('/');
  await choosePincode(page, '560094');
  await page.goto('/p/uniform-shirt?sku=SHIRT-22');
  await expect(page.getByTestId('size-guide')).toHaveCount(0);
  await page
    .getByTestId('add-to-cart')
    .getByLabel(/Deliver to me/)
    .check();
  await page.getByTestId('add-to-cart').getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByTestId('cart-status')).toContainText('Added to cart');
  await page.goto('/checkout');
  const form = page.getByTestId('address-form');
  await form.getByLabel('Full name').fill('E2E Size');
  await form.getByLabel('Mobile number').fill('9876543210');
  await form.getByLabel('House / flat, street').fill('1, Test Road');
  await form.getByLabel('City').fill('Bengaluru');
  await form.getByLabel('Pincode').fill('560094');
  await form.getByRole('button', { name: 'Save address' }).click();
  await page.getByTestId('place-order').click();
  await page.getByTestId('fake-pay').click();
  await expect(page.getByTestId('order-placed')).toBeVisible();
  const orderNo = (await page.getByTestId('order-no').innerText()).replace('Order ', '');

  // Just bought: the same size.
  await page.goto('/p/uniform-shirt');
  await expect(page.getByTestId('size-guide')).toContainText('we suggest 22 again');

  // Ten months later the child has grown.
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  await h.db.execute(sql`
    update orders set placed_at = now() - interval '10 months' where order_no = ${orderNo}`);
  await h.close();
  await page.goto('/p/uniform-shirt');
  const guide = page.getByTestId('size-guide');
  await expect(guide).toContainText('You bought size 22 of Gurukulam Uniform Shirt');
  await expect(guide).toContainText('so we suggest 24');
  await expect(guide.getByRole('button', { name: 'Chosen' })).toBeVisible();
  await expect(page.locator('legend').filter({ hasText: 'Size' })).toContainText('24');
});
