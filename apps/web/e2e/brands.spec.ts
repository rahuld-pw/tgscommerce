import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { staffLogin } from './helpers';

// Changes a shared product's brand: desktop only, and put back afterwards.
test.skip(({ isMobile }) => isMobile, 'shared catalogue: desktop only');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
let RULER = '';

test.beforeAll(async () => {
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  const [r] = (await h.db.execute(
    sql`select id::text from products where slug = 'ruler-30'`,
  )) as unknown as { id: string }[];
  RULER = r!.id;
  await h.close();
});

test.afterAll(async () => {
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  await h.db.execute(sql`update products set brand_id = null, brand = null where id = ${RULER}`);
  await h.db.execute(sql`delete from brands where name like 'Natraj E2E%'`);
  await h.close();
});

test('admins add a brand with logo and maker details, and products show it', async ({ page }) => {
  const name = `Natraj E2E ${Date.now().toString(36)}`;
  await staffLogin(page, 'catalog@penpencil.test', '/admin/brands');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page
    .locator('#f-logo')
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await page.getByLabel('Manufacturer or importer').fill('Hindustan Pencils Pvt Ltd');
  await page.getByLabel('Manufacturer address').fill('Mumbai, Maharashtra');
  await page.getByLabel('Country of origin').fill('India');
  await page.getByLabel('Supplier name').fill('City Stationers');
  await page.getByLabel('Supplier GSTIN').fill('29ABCDE1234F1Z5');
  await page.getByRole('button', { name: 'Create brand' }).click();
  await expect(page).toHaveURL(/\/admin\/brands\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('brand-logo-preview')).toBeVisible();
  await expect(page.getByLabel('Supplier name')).toHaveValue('City Stationers');

  // Give the ruler this brand.
  await page.goto(`/admin/products/${RULER}`);
  const form = page.locator('form').filter({ has: page.locator('select[name=brandId]') });
  await form.locator('select[name=brandId]').selectOption({ label: name });
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByTestId('form-status')).toContainText(/saved/i);

  // The shop shows the logo, maker details, and the brand's products; never the supplier.
  await page.goto('/p/ruler-30');
  const facts = page.getByTestId('product-facts');
  await expect(facts.getByTestId('product-brand')).toContainText(name);
  await expect(facts).toContainText('Hindustan Pencils Pvt Ltd, Mumbai, Maharashtra');
  await expect(facts).toContainText('India');
  await expect(page.getByText('City Stationers')).toHaveCount(0);
  await facts.getByTestId('product-brand').click();
  await expect(page.getByTestId('brand-header')).toContainText(`Products by ${name}`);
  await expect(page.getByRole('link', { name: /Ruler 30 cm/ }).first()).toBeVisible();
});
