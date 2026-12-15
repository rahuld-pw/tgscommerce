import { expect, type Page, test } from '@playwright/test';
import { staffLogin, unique } from './helpers';

/** Open a store's inventory from the /store chooser by its location code. */
async function openStore(page: Page, code: string) {
  await page.goto('/store');
  await page.getByTestId('store-card').filter({ hasText: code }).click();
  await expect(page.getByTestId('store-location')).toBeVisible();
  return page.url().replace(/\/$/, '');
}

const status = (page: Page) => page.getByTestId('form-status');

test('manager adjusts stock; staff only see it', async ({ page, browser }) => {
  await staffLogin(page, 'manager.gk-blr-n@gurukulam.test', '/store');
  const base = await openStore(page, 'GK-BLR-N');
  await page.getByLabel('Search SKU code or name').fill('eraser');
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByTestId('stock-row').getByRole('link', { name: 'ERASER' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('ERASER');

  await page.getByLabel('Change (units)').fill('-1');
  await page.getByLabel('Reason').fill(`e2e miscount ${unique()}`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(status(page)).toContainText('On hand is now');
  await expect(page.getByTestId('movements-table')).toContainText('e2e miscount');

  // Damage must remove stock.
  await page.getByLabel('Kind').selectOption('damage');
  await page.getByLabel('Change (units)').fill('2');
  await page.getByLabel('Reason').fill('broken');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(status(page)).toContainText('delta');

  const staff = await browser.newPage();
  await staffLogin(staff, 'staff.gk-blr-n@gurukulam.test', '/store');
  await staff.goto(page.url());
  await expect(staff.getByText('Only the store manager or an admin')).toBeVisible();
  await expect(staff.getByLabel('Change (units)')).toHaveCount(0);
  // Another store's page is a 404 for them.
  await staff.goto(base.replace(/[^/]+$/, '00000000-0000-4000-8000-000000000000'));
  await expect(staff.getByText(/not found|404/i).first()).toBeVisible();
  await staff.close();
});

test('transfer: store manager requests, admin approves and dispatches, store staff receive', async ({
  page,
  browser,
}) => {
  await staffLogin(page, 'manager.gk-blr-n@gurukulam.test', '/store');
  await openStore(page, 'GK-BLR-N');
  await page.getByRole('link', { name: 'Transfers' }).click();
  await page.getByLabel(/Lines: one per row/).fill('ERASER, 3\nPENCILS-HB, 2');
  await page.getByRole('button', { name: 'Request transfer' }).click();
  await expect(page).toHaveURL(/\/transfers\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('status-badge')).toHaveText('Requested');
  const transferNo = (await page.getByRole('heading', { level: 1 }).textContent())!.trim();
  const transferId = page.url().split('/').pop()!;

  const admin = await browser.newPage();
  await staffLogin(admin, 'admin@gurukulam.test', '/admin');
  await admin.goto('/admin/transfers?status=requested');
  await admin.getByRole('link', { name: transferNo }).click();
  await admin.getByRole('button', { name: 'Approve' }).click();
  await expect(admin.getByTestId('status-badge')).toHaveText('Approved');
  await admin.getByLabel('Dispatched PENCILS-HB').fill('1');
  await admin.getByRole('button', { name: 'Dispatch' }).click();
  await expect(admin.getByTestId('status-badge')).toHaveText('In transit');
  await admin.close();

  const staff = await browser.newPage();
  await staffLogin(staff, 'staff.gk-blr-n@gurukulam.test', '/store');
  const base = await openStore(staff, 'GK-BLR-N');
  await staff.goto(`${base}/transfers/${transferId}`);
  await staff.getByLabel('Received ERASER').fill('2');
  await staff.getByRole('button', { name: 'Receive' }).click();
  await expect(status(staff)).toContainText('note is required');
  await staff.getByLabel('Note (required if different) ERASER').fill('one missing');
  await staff.getByRole('button', { name: 'Receive' }).click();
  await expect(staff.getByTestId('status-badge')).toHaveText('Received');
  await expect(staff.getByTestId('transfer-lines')).toContainText('one missing');
  await staff.close();
});

test('cycle count: staff count and submit, manager approves', async ({ page, browser }) => {
  await staffLogin(page, 'staff.gk-blr-s@gurukulam.test', '/store');
  await openStore(page, 'GK-BLR-S');
  await page.getByRole('link', { name: 'Stock counts' }).click();
  await page.getByLabel('Category (optional)').selectOption({ label: '— Notebooks' });
  await page.getByRole('button', { name: 'Start a count' }).click();
  await expect(page).toHaveURL(/\/counts\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('status-badge')).toHaveText('Counting');
  const first = page.getByTestId('count-sheet').locator('input[type=number]').first();
  const expected = Number(
    await page
      .getByTestId('count-sheet')
      .locator('tbody tr')
      .first()
      .locator('td')
      .nth(2)
      .textContent(),
  );
  await first.fill(String(Math.max(expected - 1, 0)));
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByTestId('status-badge')).toHaveText('Awaiting approval');
  // Staff cannot approve.
  await expect(page.getByRole('button', { name: 'Approve and adjust stock' })).toHaveCount(0);
  const url = page.url();

  const mgr = await browser.newPage();
  await staffLogin(mgr, 'manager.gk-blr-s@gurukulam.test', '/store');
  await mgr.goto(url);
  await mgr.getByRole('button', { name: 'Approve and adjust stock' }).click();
  await expect(mgr.getByTestId('status-badge')).toHaveText('Approved');
  await mgr.close();
});

test('pre-assembled kits can be broken up and rebuilt', async ({ page }) => {
  await staffLogin(page, 'staff.gk-mys@gurukulam.test', '/store');
  await openStore(page, 'GK-MYS');
  await page.getByRole('link', { name: 'Assemble kits' }).click();
  const card = page.getByTestId('kit-card').filter({ hasText: 'KIT-MYS-8' });
  await card.getByLabel(/Kits \(negative to break up\)/).fill('-1');
  await card.getByRole('button', { name: 'Assemble' }).click();
  await expect(card.getByTestId('form-status')).toContainText('Kits on hand');
  await card.getByLabel(/Kits \(negative to break up\)/).fill('1');
  await card.getByRole('button', { name: 'Assemble' }).click();
  await expect(card.getByTestId('form-status')).toContainText('Kits on hand');
});

test('admin inventory overview, reorder CSV and ledger check', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await page.getByRole('link', { name: 'Inventory', exact: true }).first().click();
  await expect(page.getByTestId('inventory-summary').locator('tbody tr')).toHaveCount(4);
  await page.getByRole('button', { name: 'Check ledger' }).click();
  await expect(status(page)).toContainText('Levels match the ledger');
  const res = await page.request.get('/admin/inventory/reorder/csv');
  expect(res.status()).toBe(200);
  expect(await res.text()).toContain('suggested_qty');
  await page.goto('/admin/inventory/movements?type=transfer_in');
  await expect(page.getByRole('heading', { name: 'Movements' })).toBeVisible();
});
