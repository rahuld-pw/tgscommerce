import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { choosePincode, customerLogin, freshPhone, staffLogin } from './helpers';

/** Uniform size exchange (D-167): a parent asks for another size, the store desk swaps it. */
test('a parent asks for a bigger shirt and the store desk completes the exchange', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await customerLogin(page, freshPhone(), '/account');
  await expect(page).toHaveURL(/\/account$/);
  await page.goto('/');
  await choosePincode(page, '560094');
  await page.goto('/p/uniform-shirt');
  await page
    .getByTestId('add-to-cart')
    .getByLabel(/Deliver to me/)
    .check();
  await page.getByTestId('add-to-cart').getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByTestId('cart-status')).toContainText('Added to cart');
  await page.goto('/checkout');
  const form = page.getByTestId('address-form');
  await form.getByLabel('Full name').fill('E2E Exchange');
  await form.getByLabel('Mobile number').fill('9876543210');
  await form.getByLabel('House / flat, street').fill('1, Test Road');
  await form.getByLabel('City').fill('Bengaluru');
  await form.getByLabel('Pincode').fill('560094');
  await form.getByRole('button', { name: 'Save address' }).click();
  await page.getByTestId('place-order').click();
  await page.getByTestId('fake-pay').click();
  await expect(page.getByTestId('order-placed')).toBeVisible();
  const orderNo = (await page.getByTestId('order-no').innerText()).replace('Order ', '');

  // Shortcut: the delivery itself is covered by the fulfilment tests.
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  await h.db.execute(sql`
    update shipments set status = 'delivered', delivered_at = now()
     where order_id = (select id from orders where order_no = ${orderNo})`);
  const [ids] = (await h.db.execute(sql`
    select (select id from locations where code = 'GK-BLR-N') as north,
           (select id from skus where sku_code = 'SHIRT-26') as big,
           (select k.sku_code from order_items oi join orders o on o.id = oi.order_id
              join skus k on k.id = oi.sku_id where o.order_no = ${orderNo}) as bought`)) as unknown as {
    north: string;
    big: string;
    bought: string;
  }[];
  await h.close();
  expect(ids!.bought).toBe('SHIRT-22');

  await page.reload();
  const card = page.getByTestId('exchange-card');
  await expect(card).toContainText('Exchange for another size');
  await card.locator('select[name="toSkuId"]').selectOption(ids!.big);
  await card.locator('select[name="locationId"]').selectOption(ids!.north);
  await card.getByRole('button', { name: 'Hold this size for me' }).click();
  // The form goes once nothing is left to exchange; the row shows the hold.
  const row = page.getByTestId('exchange-row').first();
  await expect(row).toContainText('Size 22 → Size 26 × 1');
  await expect(row).toContainText('Held at the store');
  await expect(row).toContainText(/Pay ₹40/);

  const staff = await browser.newPage();
  await staffLogin(staff, 'staff.gk-blr-n@gurukulam.test', `/store/${ids!.north}/exchanges`);
  const desk = staff.getByTestId('desk-exchange').filter({ hasText: `${orderNo}-X1` });
  await expect(desk).toContainText(/Collect ₹40/);
  await desk.locator('select[name="condition"]').selectOption('resellable');
  await desk.locator('select[name="method"]').selectOption('cash');
  await desk.getByRole('button', { name: 'Exchange now' }).click();
  // Done: the row moves to the last week's list.
  await expect(desk).toContainText('Exchanged');
  await expect(desk.getByRole('button', { name: 'Exchange now' })).toHaveCount(0);
  await staff.close();

  await page.reload();
  await expect(page.getByTestId('exchange-row').first()).toContainText('Exchanged');
});
