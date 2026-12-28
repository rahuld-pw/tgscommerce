import { expect, type Page, test } from '@playwright/test';
import { choosePincode, customerLogin, freshPhone } from './helpers';

/**
 * Uniforms carry no seeded offers (see CLAUDE.md), so these flows do not depend on the calendar.
 * Each test logs in with a fresh number, so carts and addresses start empty.
 */

async function addShirt(page: Page, fulfilment: RegExp) {
  await page.goto('/p/uniform-shirt');
  await page.getByTestId('add-to-cart').getByLabel(fulfilment).check();
  await page.getByTestId('add-to-cart').getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByTestId('cart-status')).toContainText('Added to cart');
}

test('guest pickup cart → login merges it → pay → invoice', async ({ page }) => {
  await page.goto('/');
  await choosePincode(page, '560094');
  await addShirt(page, /Pickup at PenPencil School, Bengaluru North/);
  await expect(page.getByTestId('cart-count')).toHaveText('1');

  await page.goto('/cart');
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
  await page.getByTestId('go-checkout').click();
  await customerLogin(page, freshPhone());
  await expect(page).toHaveURL(/\/checkout$/);
  // Pickup only: no delivery address needed.
  await expect(page.getByText('All items are for pickup; no address needed.')).toBeVisible();
  await page.getByTestId('place-order').click();

  await expect(page).toHaveURL(/\/checkout\/pay\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('pay-amount')).toHaveText('₹350');
  await page.getByRole('button', { name: 'Simulate a failed payment' }).click();
  await expect(page.getByTestId('pay-failed')).toBeVisible();
  await page.getByTestId('fake-pay').click();

  await expect(page).toHaveURL(/\/orders\/GK-\d{6}-\d{5}\?placed=1$/);
  await expect(page.getByTestId('order-placed')).toBeVisible();
  await expect(page.getByTestId('order-total')).toHaveText('₹350');
  // The pickup code and QR show once the store marks it ready (D-183, e2e/fulfilment.spec.ts).
  await expect(page.getByTestId('pickup-code-soon')).toBeVisible();

  // PDFs open in a new tab, with a download button beside them.
  await expect(page.getByTestId('invoice-link').first()).toHaveAttribute('target', '_blank');
  await expect(page.getByTestId('invoice-link-download').first()).toHaveAttribute('download', '');
  const href = await page.getByTestId('invoice-link').first().getAttribute('href');
  const pdf = await page.request.get(href!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

  const orderNo = (await page.getByTestId('order-no').innerText()).replace('Order ', '');
  await expect(page.getByTestId('cart-count')).toHaveCount(0);
  await page.goto('/account/orders');
  await expect(page.getByRole('link', { name: new RegExp(orderNo) })).toBeVisible();

  // Someone else cannot open the order or its invoice.
  const other = await page.context().browser()!.newPage();
  await customerLogin(other, freshPhone(), '/account');
  await expect(other).toHaveURL(/\/account$/);
  expect((await other.request.get(href!)).status()).toBe(404);
  await other.goto(`/orders/${orderNo}`);
  await expect(other.getByText('This page could not be found.')).toBeVisible();
  await other.close();
});

test('delivery with a new address and ship-together', async ({ page }) => {
  await customerLogin(page, freshPhone(), '/account');
  await expect(page).toHaveURL(/\/account$/);
  await page.goto('/');
  await choosePincode(page, '560094');
  await addShirt(page, /Deliver to me/);
  // ₹350 of goods against free delivery from ₹499 (D-153).
  await page.goto('/cart');
  await expect(page.getByTestId('free-delivery').first()).toContainText(
    'Add ₹149 more for free delivery',
  );
  await page.goto('/p/water-bottle');
  // Pickup is preselected in a city with a store (D-125); this test is about delivery.
  await page
    .getByTestId('add-to-cart')
    .getByLabel(/Deliver to me/)
    .check();
  await page.getByTestId('add-to-cart').getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByTestId('cart-status')).toContainText('Added to cart');

  await page.goto('/cart');
  await expect(page.getByTestId('cart-line')).toHaveCount(2);
  await page.getByTestId('ship-together').check();
  await expect(page.getByTestId('shipments')).toContainText('one part');
  await page.getByTestId('go-checkout').click();

  await expect(page).toHaveURL(/\/checkout$/);
  const form = page.getByTestId('address-form');
  await form.getByLabel('Full name').fill('E2E Parent');
  await form.getByLabel('Mobile number').fill('9876543210');
  await form.getByLabel('House / flat, street').fill('1, Test Road');
  await form.getByLabel('City').fill('Bengaluru');
  await form.getByLabel('Pincode').fill('560094');
  await form.getByRole('button', { name: 'Save address' }).click();
  await expect(page.getByTestId('addresses')).toContainText('E2E Parent');

  const total = await page.getByTestId('sum-total').innerText();
  await page.getByTestId('place-order').click();
  await expect(page.getByTestId('pay-amount')).toHaveText(total);
  await page.getByTestId('fake-pay').click();
  await expect(page.getByTestId('order-placed')).toBeVisible();
  await expect(page.getByTestId('order-total')).toHaveText(total);
  await expect(page.getByTestId('shipment')).toHaveCount(1);
  await expect(page.getByTestId('order-address')).toContainText('E2E Parent');

  // Buy it again (D-154): the same items go back in the cart at today's prices.
  await page.getByTestId('reorder').getByRole('button', { name: 'Add to cart again' }).click();
  await expect(page.getByTestId('reorder').getByRole('status')).toContainText('item(s) added');
  await page.goto('/cart');
  await expect(page.getByTestId('cart-line')).toHaveCount(2);
});

test('REST: guest cart token, quantity patch and webhook signature check', async ({ request }) => {
  const prod = await request.get('/api/v1/products/uniform-shirt');
  const skuId: string = (await prod.json()).product.skus[0].id;

  const add = await request.post('/api/v1/cart/items', {
    data: { skuId, quantity: 2, fulfilment: 'delivery' },
  });
  expect(add.status()).toBe(201);
  const { cart, cartToken } = await add.json();
  expect(cartToken).toMatch(/.{20,}/);
  expect(cart.lines).toHaveLength(1);

  const patch = await request.patch(`/api/v1/cart/items/${cart.lines[0].id}`, {
    data: { quantity: 3 },
    headers: { 'x-cart-token': cartToken },
  });
  expect(patch.status()).toBe(200);
  expect((await patch.json()).cart.lines[0].quantity).toBe(3);

  const get = await request.get('/api/v1/cart?pincode=560094', {
    headers: { 'x-cart-token': cartToken },
  });
  const body = await get.json();
  expect(body.cart.itemCount).toBe(3);
  expect(body.cart.quote.totals.totalPaise).toBeGreaterThan(0);

  const hook = await request.post('/api/v1/webhooks/razorpay', {
    data: '{"event":"payment.captured"}',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': 'bad' },
  });
  expect(hook.status()).toBe(400);
});
