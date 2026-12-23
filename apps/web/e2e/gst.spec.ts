import { expect, test } from '@playwright/test';
import { staffLogin } from './helpers';

/** GST returns export (D-163): admins see this month's GSTR-1 tables and download them. */
test('admins see GSTR-1 tables and download the CSV', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/admin/gst');
  await expect(page.getByRole('heading', { name: 'GST returns (GSTR-1)' })).toBeVisible();
  // Invoices are stamped when orders are placed, so look at the current IST month.
  const month = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 7);
  await page.getByLabel('Month').fill(month);
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page).toHaveURL(new RegExp(`month=${month}`));
  await expect(page.getByTestId('gst-summary')).toContainText('29-Karnataka');
  await expect(page.getByTestId('gst-b2cs')).toContainText('29-Karnataka');
  await expect(page.getByTestId('gst-hsn')).toBeVisible();

  const href = await page.getByTestId('gst-csv-b2cs').getAttribute('href');
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('text/csv');
  expect(await res.text()).toMatch(/^Type,Place Of Supply,Rate/);
});
