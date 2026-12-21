import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { staffLogin } from './helpers';

// Changes the name and logo every page shows: desktop only, and put back afterwards.
test.skip(({ isMobile }) => isMobile, 'shared shop content: desktop only');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test.afterAll(async () => {
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  await h.db.execute(sql`delete from settings where key = 'site_brand'`);
  await h.close();
});

test('the default mark is not the old letter tile', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('header').first().getByTestId('brand-mark')).toBeVisible();
  await expect(page.locator('header').first()).toContainText('Gurukulam Store');
});

test('admins change the shop name and logo', async ({ page, request }) => {
  await staffLogin(page, 'catalog@gurukulam.test', '/admin/content');
  const card = page.getByTestId('brand-card');
  await card.locator('#f-shopName').fill('Vidya Kart');
  await card
    .locator('#f-logo')
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await card.getByRole('button', { name: 'Save name and logo' }).click();
  await expect(card.getByTestId('form-status')).toContainText('Shop name and logo saved');

  await page.goto('/');
  const header = page.locator('header').first();
  await expect(header).toContainText('Vidya Kart');
  const logo = header.getByTestId('brand-logo');
  await expect(logo).toBeVisible();
  await expect(page).toHaveTitle(/Vidya Kart/);
  await expect(page.locator('footer')).toContainText('Vidya Kart');

  const src = (await logo.getAttribute('src'))!;
  const img = await request.get(src);
  expect(img.headers()['content-type']).toBe('image/png');
  expect(img.headers()['cache-control']).toContain('immutable');
  expect(Buffer.from(await img.body())).toEqual(PNG);
  const api = await request.get('/api/v1/site/brand');
  expect(await api.json()).toMatchObject({ shopName: 'Vidya Kart', showName: true });

  // Not an image: refused, nothing changes.
  await page.goto('/admin/content');
  await card.locator('#f-logo').setInputFiles({
    name: 'logo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  });
  await card.getByRole('button', { name: 'Save name and logo' }).click();
  await expect(card.getByTestId('form-status')).toContainText('PNG, JPEG or WebP');

  // Back to the defaults.
  await page.goto('/admin/content');
  await card.locator('#f-shopName').fill('');
  await card.getByLabel('Remove the logo and use the default mark').check();
  await card.getByRole('button', { name: 'Save name and logo' }).click();
  await expect(card.getByTestId('form-status')).toContainText('Shop name and logo saved');
  await page.goto('/');
  await expect(page.locator('header').first().getByTestId('brand-mark')).toBeVisible();
  await expect(page.locator('header').first()).toContainText('Gurukulam Store');
});
