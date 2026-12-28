import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { staffLogin } from './helpers';

async function northId() {
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  const [r] = (await h.db.execute(
    sql`select id from locations where code = 'GK-BLR-N'`,
  )) as unknown as { id: string }[];
  await h.close();
  return r!.id;
}

/** Counter sales (D-173): scan, take cash, give change, and the bill lands in today's list. */
test('store staff ring up a walk-in cash sale at the counter', async ({ page }) => {
  test.setTimeout(90_000);
  const north = await northId();
  await staffLogin(page, 'staff.gk-blr-n@penpencil.test', '/store');
  await page.goto(`/store/${north}/counter`);
  await expect(page.getByRole('heading', { name: 'Counter sale' })).toBeVisible();

  // A scanner types the code and presses Enter: an exact match goes straight into the bill.
  const scan = page.getByTestId('counter-scan');
  await scan.fill('BOTTLE');
  await scan.press('Enter');
  await expect(page.getByTestId('counter-line')).toHaveCount(1);
  await page.getByRole('button', { name: 'One more' }).click();
  await expect(page.getByTestId('counter-qty')).toHaveText('2');
  const total = await page.getByTestId('counter-total').innerText();
  expect(total).toMatch(/₹/);

  await page.getByLabel('Cash received (₹)').fill('2000');
  await expect(page.getByText(/Change to give/)).toBeVisible();
  await page.getByTestId('counter-complete').click();
  const done = page.getByTestId('counter-done');
  await expect(done).toContainText(/Sale GK-\d{6}-\d+ saved/);
  await expect(done).toContainText(total);
  await expect(page.getByTestId('counter-change')).toContainText('Give back');
  const orderNo = /GK-\d{6}-\d+/.exec(await done.innerText())![0];

  // The invoice opens for staff of the store.
  const href = await done
    .getByRole('link', { name: 'GST invoice (opens in a new tab)' })
    .getAttribute('href');
  const pdf = await page.request.get(href!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toContain('application/pdf');

  await done.getByRole('button', { name: 'New sale' }).click();
  await expect(page.getByTestId('counter-bill')).toContainText('Scan items to start a bill.');
  await expect(page.getByTestId('counter-today')).toContainText(orderNo);

  // The till close counts the cash.
  await page.goto(`/store/${north}/till`);
  await expect(page.locator('body')).toContainText(/Cash/);
});

test('labels page draws a barcode for an item', async ({ page }) => {
  const north = await northId();
  await staffLogin(page, 'staff.gk-blr-n@penpencil.test', '/store');
  await page.goto(`/store/${north}/counter/labels?q=BOTTLE`);
  const sheet = page.getByTestId('label-sheet');
  await expect(sheet.locator('svg').first()).toBeVisible();
  await expect(sheet).toContainText('BOTTLE');
  // Staff (not managers) cannot change barcodes.
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
});
