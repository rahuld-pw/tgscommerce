import { expect, type Page, test } from '@playwright/test';
import { choosePincode, customerLogin, freshPhone, staffLogin } from './helpers';

/**
 * Phase 7: a Mumbai order ships from the central warehouse by courier (the test courier):
 * pack, book an AWB, print the label, hand over; scans arrive through the webhook path; an NDR
 * goes back to origin and the warehouse confirms the return.
 */

async function orderToMumbai(page: Page) {
  await customerLogin(page, freshPhone(), '/account');
  await expect(page).toHaveURL(/\/account$/);
  await page.goto('/');
  await choosePincode(page, '400001');
  await page.goto('/p/uniform-shirt');
  await page.getByTestId('add-to-cart').getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByTestId('cart-status')).toContainText('Added to cart');
  await page.goto('/checkout');
  const form = page.getByTestId('address-form');
  await form.getByLabel('Full name').fill('E2E Parent');
  await form.getByLabel('Mobile number').fill('9876543210');
  await form.getByLabel('House / flat, street').fill('1, Marine Drive');
  await form.getByLabel('City').fill('Mumbai');
  await form.getByLabel('State').selectOption('Maharashtra');
  await form.getByLabel('Pincode').fill('400001');
  await form.getByRole('button', { name: 'Save address' }).click();
  await expect(page.getByTestId('addresses')).toContainText('E2E Parent');
  await page.getByTestId('place-order').click();
  await page.getByTestId('fake-pay').click();
  await expect(page.getByTestId('order-placed')).toBeVisible();
  return (await page.getByTestId('order-no').innerText()).replace('Order ', '');
}

test('courier: book, label, hand over, scans, NDR → return to origin', async ({
  page,
  browser,
}) => {
  const orderNo = await orderToMumbai(page);

  const staff = await browser.newPage();
  await staffLogin(staff, 'staff.cwh-blr@penpencil.test', '/store');
  await staff.goto('/store');
  await staff.getByTestId('store-card').filter({ hasText: 'CWH-BLR' }).click();
  await expect(staff.getByTestId('store-location')).toBeVisible();
  const base = staff.url().replace(/\/$/, '');
  await staff.goto(`${base}/orders?status=all&q=${orderNo}`);
  await staff.getByTestId('shipment-row').getByRole('link').first().click();
  await expect(staff.getByTestId('shipment-panel')).toBeVisible();
  const shipmentUrl = staff.url();
  const shipmentId = shipmentUrl.split('/').pop()!;

  await staff.getByRole('button', { name: 'Start packing' }).click();
  await expect(staff.getByTestId('shipment-status')).toHaveText('Being packed');
  await staff.getByRole('button', { name: 'Packed', exact: true }).click();
  await expect(staff.getByTestId('shipment-status')).toHaveText('Ready to ship');
  await staff.reload();
  await staff.getByLabel('Courier and rate').selectOption('fake-surface');
  await staff.getByRole('button', { name: 'Book with Test courier' }).click();
  await expect(staff.getByTestId('courier-info')).toContainText(/AWB FK\d+/);
  await expect(staff.getByTestId('courier-info')).toContainText('Pickup requested');

  const label = await staff.request.get(`/api/v1/shipments/${shipmentId}/label`);
  expect(label.status()).toBe(200);
  expect(label.headers()['content-type']).toContain('application/pdf');

  await staff.getByRole('button', { name: 'Handed to courier' }).click();
  await expect(staff.getByTestId('shipment-status')).toHaveText('With courier');

  // Webhooks without the token are refused.
  const bad = await staff.request.post('/api/v1/webhooks/shipping/fake', {
    headers: { 'x-api-key': 'wrong' },
    data: { awb: 'FK1', current_status: 'DELIVERED' },
  });
  expect(bad.status()).toBe(401);

  const admin = await browser.newPage();
  await staffLogin(admin, 'admin@penpencil.test', '/admin');
  await admin.goto(`/admin/orders/${shipmentId}`);
  const scan = async (label: string, expected: string) => {
    await admin.getByLabel('Scan', { exact: true }).selectOption(label);
    await admin.getByRole('button', { name: 'Scan', exact: true }).click();
    await expect(admin.getByTestId('shipment-status')).toHaveText(expected);
  };
  await scan('IN TRANSIT', 'In transit');
  await scan('OUT FOR DELIVERY', 'Out for delivery');
  await scan('UNDELIVERED', 'Delivery issue');
  await expect(admin.getByTestId('ndr-reason')).toContainText('attempt 1');

  await admin.goto('/admin/couriers?f=ndr');
  await expect(admin.getByTestId('courier-row').filter({ hasText: orderNo })).toBeVisible();
  await admin.getByTestId('courier-row').filter({ hasText: orderNo }).getByRole('link').click();
  await admin.getByLabel('Instruction').selectOption('rto');
  await admin.getByLabel('Note for the courier').fill('customer unreachable');
  await admin.getByRole('button', { name: 'Send instruction' }).click();
  await expect(admin.getByTestId('shipment-status')).toHaveText('Returning to store');
  await admin.close();

  await page.goto(`/orders/${orderNo}`);
  await expect(page.getByTestId('courier-tracking')).toContainText(/AWB FK\d+/);
  await expect(page.getByTestId('courier-scans')).toContainText('UNDELIVERED');
  // Oldest scan first, latest (the current one) last, like the status timeline.
  const scans = page.getByTestId('courier-scans').locator('li');
  await expect(scans.last()).toContainText(/UNDELIVERED|RTO/);
  const texts = await scans.allInnerTexts();
  // Each scan once, though the courier reports it twice (D-202).
  expect(texts.filter((x) => /IN TRANSIT/.test(x))).toHaveLength(1);
  expect(texts.findIndex((x) => x.includes('IN TRANSIT'))).toBeLessThan(
    texts.findIndex((x) => x.includes('OUT FOR DELIVERY')),
  );

  await staff.goto(shipmentUrl);
  await staff.getByLabel('Reason').fill('parcel back on the shelf');
  await staff.getByRole('button', { name: 'Parcel returned here' }).click();
  await expect(staff.getByTestId('shipment-status')).toHaveText('Returned to store');
  await staff.close();

  await page.reload();
  await expect(page.getByTestId('shipment')).toContainText('Returned to store');
});
