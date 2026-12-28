import { expect, test } from '@playwright/test';
import { staffLogin, unique } from './helpers';

// D-195 bulk delete and D-196 import field guide.
test.skip(({ isMobile }) => isMobile, 'admin flow: desktop only');

test('import guide, CSV template, then bulk delete as a super admin', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await page.goto('/admin/import');
  const guide = page.getByTestId('csv-guide-products');
  await expect(guide).toContainText('product_slug');
  await expect(guide.locator('tr', { hasText: 'price_inr' })).toContainText('Required');
  await expect(guide.locator('tr', { hasText: 'barcode' })).toContainText('Optional');
  await expect(guide.locator('tr', { hasText: 'hsn_code' })).toContainText(
    'heading must be present',
  );
  const tpl = await page.request.get('/admin/export/products?template=1');
  expect(tpl.status()).toBe(200);
  expect((await tpl.text()).replace(/^\uFEFF/, '')).toMatch(/^product_slug,product_name,/);

  // Make two throwaway products through the import itself.
  const slug = `bulkdel-${unique()}`;
  const csv = [
    'product_slug,product_name,category_slug,hsn_code,gst_rate_percent,sku_code,sku_title,mrp_inr,price_inr',
    `${slug}-a,Bulk delete A ${slug},accessories,,18,${slug}-A,One,100,90`,
    `${slug}-b,Bulk delete B ${slug},accessories,,18,${slug}-B,One,100,90`,
  ].join('\n');
  await page.getByLabel('What').selectOption('products');
  await page.locator('#f-csv').setInputFiles({
    name: 'p.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  await page.getByLabel('Check only (dry run)').uncheck();
  await page.getByRole('button', { name: 'Import' }).click();
  await expect(page.getByTestId('form-status')).toContainText(/2/);

  await page.goto(`/admin/products?q=${slug}`);
  await expect(page.getByTestId('product-table').locator('tbody tr')).toHaveCount(2);
  await page.getByLabel(`Select Bulk delete A ${slug}`).check();
  await page.getByLabel(`Select Bulk delete B ${slug}`).check();
  await expect(page.getByTestId('bulk-bar')).toContainText('2 selected');
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Delete selected' }).click();
  await expect(page.getByTestId('bulk-status')).toContainText('2 deleted.');
  await page.goto(`/admin/products?q=${slug}`);
  await expect(page.getByTestId('product-table')).toHaveCount(0);
});

test('catalogue admins do not get bulk delete', async ({ page }) => {
  await staffLogin(page, 'catalog@gurukulam.test', '/admin');
  await page.goto('/admin/products');
  await expect(page.getByTestId('product-table')).toBeVisible();
  await expect(page.getByTestId('bulk-bar')).toHaveCount(0);
});

test('product list pages: page numbers and rows per page', async ({ page }) => {
  await staffLogin(page, 'catalog@gurukulam.test', '/admin');
  await page.goto('/admin/products');
  const pager = page.getByTestId('pager');
  await expect(pager).toContainText('Rows per page');
  await expect(page.getByTestId('product-table').locator('tbody tr')).toHaveCount(20);
  await page.getByRole('link', { name: 'Page 2', exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByRole('link', { name: 'Page 2', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await pager.getByRole('link', { name: '50', exact: true }).click();
  await expect(page).toHaveURL(/size=50/);
});

test('start fresh: super admins only, and the typed phrase is required', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await page.goto('/admin/reset');
  await expect(page.getByTestId('reset-groups')).toContainText('Stores and schools');
  await page.getByLabel(/Orders and customer activity/).check();
  await page.getByLabel('Type START FRESH to confirm').fill('nope');
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByTestId('form-status')).toContainText('START FRESH');
  // Nothing was cleared.
  await page.goto('/admin/products');
  await expect(page.getByTestId('product-table')).toBeVisible();

  await page.context().clearCookies();
  await staffLogin(page, 'catalog@gurukulam.test', '/admin');
  const res = await page.goto('/admin/reset');
  expect(res?.status()).toBe(404);
});
