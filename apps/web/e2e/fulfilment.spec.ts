import { expect, type Page, test } from '@playwright/test';
import { choosePincode, customerLogin, freshPhone, staffLogin } from './helpers';

/**
 * Phase 6: store pickup handover and own delivery with the OTP. Uniform shirts carry no seeded
 * offers, so totals do not depend on the calendar.
 */

const status = (page: Page) => page.getByTestId('form-status');

async function orderShirt(page: Page, fulfilment: RegExp, withAddress: boolean) {
  await customerLogin(page, freshPhone(), '/account');
  await expect(page).toHaveURL(/\/account$/);
  await page.goto('/');
  await choosePincode(page, '560094');
  await page.goto('/p/uniform-shirt');
  await page.getByTestId('add-to-cart').getByLabel(fulfilment).check();
  await page.getByTestId('add-to-cart').getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByTestId('cart-status')).toContainText('Added to cart');
  await page.goto('/checkout');
  if (withAddress) {
    const form = page.getByTestId('address-form');
    await form.getByLabel('Full name').fill('E2E Parent');
    await form.getByLabel('Mobile number').fill('9876543210');
    await form.getByLabel('House / flat, street').fill('1, Test Road');
    await form.getByLabel('City').fill('Bengaluru');
    await form.getByLabel('Pincode').fill('560094');
    await form.getByRole('button', { name: 'Save address' }).click();
    await expect(page.getByTestId('addresses')).toContainText('E2E Parent');
  }
  await page.getByTestId('place-order').click();
  await page.getByTestId('fake-pay').click();
  await expect(page.getByTestId('order-placed')).toBeVisible();
  return (await page.getByTestId('order-no').innerText()).replace('Order ', '');
}

/** Open the North store's queue filtered to one order, then its shipment. */
async function openShipment(staff: Page, orderNo: string) {
  await staff.goto('/store');
  await staff.getByTestId('store-card').filter({ hasText: 'GK-BLR-N' }).click();
  await expect(staff.getByTestId('store-location')).toBeVisible();
  const base = staff.url().replace(/\/$/, '');
  await staff.goto(`${base}/orders?status=all&q=${orderNo}`);
  await staff.getByTestId('shipment-row').getByRole('link').first().click();
  await expect(staff.getByTestId('shipment-panel')).toBeVisible();
  return base;
}

test('pickup: pack, ready, wrong code refused, right code hands over', async ({
  page,
  browser,
}) => {
  const orderNo = await orderShirt(page, /Pickup at PenPencil School, Bengaluru North/, false);
  // The code is shared only once the parcel is ready (D-183).
  await expect(page.getByTestId('pickup-code')).toHaveCount(0);
  await expect(page.getByTestId('pickup-code-soon')).toBeVisible();

  const staff = await browser.newPage();
  await staffLogin(staff, 'staff.gk-blr-n@penpencil.test', '/store');
  const base = await openShipment(staff, orderNo);
  await staff.getByRole('button', { name: 'Start packing' }).click();
  await expect(staff.getByTestId('shipment-status')).toHaveText('Being packed');
  await staff.getByRole('button', { name: 'Ready for pickup' }).click();
  await expect(staff.getByTestId('shipment-status')).toHaveText('Ready for pickup');

  await page.reload();
  await expect(page.getByTestId('shipment')).toContainText('Ready for pickup');
  const code = await page.getByTestId('pickup-code').innerText();
  await expect(page.getByTestId('pickup-qr').locator('svg')).toBeVisible();

  await staff.goto(`${base}/pickup`);
  const wrong = code === '000000' ? '111111' : '000000';
  await staff.getByLabel('Pickup code').fill(wrong);
  await staff.getByLabel('Order or shipment number (optional)').fill(`${orderNo}-1`);
  await staff.getByRole('button', { name: 'Verify' }).click();
  await expect(staff.getByTestId('verify-status')).toContainText(/not right/);
  await expect(staff.getByTestId('pickup-match')).toHaveCount(0);

  // The right code alone finds the order (lookup by code).
  await staff.getByLabel('Pickup code').fill(code);
  await staff.getByLabel('Order or shipment number (optional)').fill('');
  await staff.getByRole('button', { name: 'Verify' }).click();
  await expect(staff.getByTestId('pickup-match')).toContainText('Uniform');
  // Who is collecting (D-202).
  await expect(staff.getByTestId('pickup-customer')).toContainText(/Phone/);
  await staff.getByRole('button', { name: 'Hand over' }).click();
  await expect(status(staff)).toContainText(`Handed over (order ${orderNo})`);
  await staff.close();

  await page.reload();
  await expect(page.getByTestId('shipment')).toContainText('Delivered');
  await expect(page.getByTestId('pickup-code')).toHaveCount(0);
});

test('own delivery: assign agent, out for delivery, agent completes with the OTP', async ({
  page,
  browser,
}) => {
  const orderNo = await orderShirt(page, /Deliver to me/, true);
  await expect(page.getByTestId('cancel-order')).toBeVisible();

  const staff = await browser.newPage();
  await staffLogin(staff, 'staff.gk-blr-n@penpencil.test', '/store');
  await openShipment(staff, orderNo);
  // Agents are listed by who they are, not by an id (D-202).
  await expect(staff.getByLabel('Agent').locator('option').nth(1)).toContainText('@penpencil.test');
  await staff.getByLabel('Agent').selectOption({ index: 1 });
  await staff.getByRole('button', { name: 'Save' }).click();
  await expect(status(staff).first()).toContainText('Agent saved');
  await staff.reload();
  await staff.getByRole('button', { name: 'Start packing' }).click();
  await expect(staff.getByTestId('shipment-status')).toHaveText('Being packed');
  await staff.getByRole('button', { name: 'Out for delivery' }).click();
  await expect(staff.getByTestId('shipment-status')).toHaveText('Out for delivery');
  await staff.close();

  await page.reload();
  await expect(page.getByTestId('cancel-order')).toHaveCount(0);
  const otp = (await page.getByTestId('delivery-otp').locator('p.font-mono').innerText()).trim();
  expect(otp).toMatch(/^\d{6}$/);
  // The code also comes as a QR for the agent to scan (D-126).
  await expect(page.getByTestId('delivery-qr').locator('svg')).toBeVisible();

  // Live tracking (D-205): nothing to show until the agent shares a position.
  await expect(page.getByTestId('live-summary')).toContainText('Waiting');

  const agent = await browser.newPage({
    geolocation: { latitude: 13.0358, longitude: 77.597 },
    permissions: ['geolocation'],
  });
  await staffLogin(agent, 'agent.gk-blr-n@penpencil.test', '/agent');
  await agent.getByRole('link', { name: `Drop ${orderNo}-1` }).click();
  await expect(agent.getByTestId('drop-status')).toHaveText('Out for delivery');
  await expect(agent.getByTestId('live-share')).toHaveAttribute('data-state', 'on');
  await expect(agent.getByTestId('live-share')).toContainText('Last sent');
  await page.reload();
  // The test address has no map pin, so there is a position but no distance.
  await expect(page.getByTestId('live-updated')).toBeVisible();
  await expect(page.getByTestId('live-summary')).toContainText('no map location');
  await agent.getByLabel('Customer’s OTP').fill(otp === '000000' ? '111111' : '000000');
  await agent.getByRole('button', { name: 'Complete delivery' }).click();
  await expect(status(agent).first()).toContainText(/not right/);
  await expect(agent.getByTestId('qr-scan')).toBeVisible();
  // A scanned QR for another delivery is refused without using up a try.
  await agent.getByLabel('Customer’s OTP').fill(`GKDELIVER:GK-OTHER-1:${otp}`);
  await agent.getByRole('button', { name: 'Complete delivery' }).click();
  await expect(status(agent).first()).toContainText(/another delivery/);
  // What the scanner puts in the field: the QR text for this drop.
  await agent.getByLabel('Customer’s OTP').fill(`GKDELIVER:${orderNo}-1:${otp}`);
  await agent.getByRole('button', { name: 'Complete delivery' }).click();
  await expect(agent.getByTestId('drop-status')).toHaveText('Delivered');
  await agent.close();

  await page.reload();
  await expect(page.getByTestId('shipment')).toContainText('Delivered');
  await expect(page.getByTestId('delivery-otp')).toHaveCount(0);
  await expect(page.getByTestId('live-tracking')).toHaveCount(0);
  // Delivered uniforms can be returned (unused with tags).
  await expect(page.getByTestId('return-form')).toBeVisible();
});

test('customer cancels before packing and sees the refund', async ({ page }) => {
  await orderShirt(page, /Deliver to me/, true);
  await page.getByLabel('Why are you cancelling?').fill('ordered the wrong size');
  await page.getByRole('button', { name: 'Cancel order' }).click();
  // The form goes away once nothing is left to cancel.
  await expect(page.getByTestId('cancel-order')).toHaveCount(0);
  await expect(page.getByTestId('shipment')).toContainText('Cancelled');
  await page.reload();
  await expect(page.getByTestId('order-refunds')).toContainText('Refunded');
  await expect(page.getByTestId('cancel-order')).toHaveCount(0);
});
