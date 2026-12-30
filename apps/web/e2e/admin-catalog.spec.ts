import { expect, test } from '@playwright/test';
import { logout, staffLogin, unique } from './helpers';

test('central admin creates a product with a SKU and finds it in the store', async ({ page }) => {
  const id = unique();
  await staffLogin(page, 'catalog@penpencil.test', '/admin');
  await page.goto('/admin/products/new');
  await page.getByLabel('Name').fill(`Drawing Book ${id}`);
  await page.getByLabel('Slug').fill(`drawing-book-${id}`);
  await page.getByLabel('Status').selectOption('active');
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'accessories' }); // no seeded offer here, so the shelf price is the SKU price;
  await page.getByLabel('HSN code').fill('4820');
  await page.getByLabel('GST rate').selectOption('12');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}$/);

  const newSku = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Add SKU' }) });
  await newSku.getByLabel('SKU code').fill(`DRW-${id}`);
  await newSku.getByLabel('Title').fill('A4, 40 pages');
  await newSku.getByLabel('MRP (₹)').fill('60');
  await newSku.getByLabel('Price (₹)').fill('70');
  await newSku.getByRole('button', { name: 'Add SKU' }).click();
  await expect(newSku.getByTestId('form-status')).toContainText('price_above_mrp');
  await newSku.getByLabel('Price (₹)').fill('55');
  await newSku.getByRole('button', { name: 'Add SKU' }).click();
  await expect(newSku.getByTestId('form-status')).toContainText('Saved');
  await expect(page.getByLabel('SKU code').first()).toHaveValue(`DRW-${id}`.toUpperCase());

  const editUrl = page.url();

  await page.goto(`/p/drawing-book-${id}`);
  await expect(page.getByRole('heading', { name: `Drawing Book ${id}` })).toBeVisible();
  await expect(page.getByTestId('price').first()).toHaveText('₹55');

  // D-204: sold only in kits → no buy box, and it drops out of search.
  await page.goto(editUrl);
  await page.getByLabel('Sold only in kits').check();
  const productForm = page.locator('form').filter({ has: page.getByLabel('Sold only in kits') });
  await productForm.getByRole('button', { name: 'Save' }).click();
  await expect(productForm.getByTestId('form-status')).toContainText('Saved');
  await page.goto(`/p/drawing-book-${id}`);
  await expect(page.getByTestId('kit-only')).toContainText('Sold only as part of a kit');
  await expect(page.getByRole('button', { name: /add to cart/i })).toHaveCount(0);
  await page.goto(`/search?q=${encodeURIComponent(`Drawing Book ${id}`)}`);
  await expect(page.getByRole('link', { name: new RegExp(`Drawing Book ${id}`) })).toHaveCount(0);
});

test('CSV export → dry-run import reports no changes', async ({ page }) => {
  await staffLogin(page, 'catalog@penpencil.test', '/admin/import');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: /Prices/ }).click();
  const file = await (await download).path();
  await page.getByLabel('What').selectOption('prices');
  await page.getByLabel(/CSV file/).setInputFiles(file!);
  await page.getByRole('button', { name: 'Import' }).click();
  await expect(page.getByTestId('form-status')).toContainText('Check passed');
  await expect(page.getByTestId('form-status')).toContainText('0 updated');
});

test('locations: read-only for central admin, editable by super admin', async ({ page }) => {
  await staffLogin(page, 'catalog@penpencil.test', '/admin/locations');
  await page
    .getByRole('row')
    .filter({ hasText: /GK-BLR-S\b/ })
    .getByRole('link')
    .click();
  await expect(page.getByText('Read only')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Generate pincodes' })).toHaveCount(0);

  await logout(page);
  await staffLogin(page, 'admin@penpencil.test', '/admin/locations');
  await page
    .getByRole('row')
    .filter({ hasText: /GK-BLR-S\b/ })
    .getByRole('link')
    .click();
  await page.getByRole('button', { name: 'Generate pincodes' }).click();
  await expect(page.getByTestId('form-status')).toContainText('pincodes within the radius');
});
