import { expect, test } from '@playwright/test';
import { choosePincode } from './helpers';

test('category page: "Add" puts a product without variants straight in the cart', async ({
  page,
}) => {
  await page.goto('/');
  await choosePincode(page, '560094');
  await page.goto('/c/writing');
  const eraser = page.getByTestId('product-card').filter({ hasText: 'Dust-free Eraser' });
  await eraser.getByRole('button', { name: /Add Dust-free Eraser .* to cart/ }).click();
  const drawer = page.getByTestId('cart-drawer');
  await expect(drawer).toBeVisible();
  await expect(
    drawer.getByTestId('drawer-line').filter({ hasText: 'Dust-free Eraser' }),
  ).toBeVisible();
  await expect(page.getByTestId('cart-count')).toHaveText('1');

  // Products with sizes open the product page instead.
  await page.goto('/c/uniforms');
  const shirt = page.getByTestId('product-card').filter({ hasText: 'Uniform Shirt' });
  await expect(shirt.getByTestId('quick-add')).toHaveCount(0);
  await shirt.getByTestId('choose-options').click();
  await expect(page).toHaveURL(/\/p\/uniform-shirt/);
});

test('product page: frequently bought together, related and similar rows', async ({ page }) => {
  await page.goto('/p/pencils-hb');
  const together = page.getByTestId('frequently-bought');
  await expect(together.getByRole('heading', { name: 'Frequently bought together' })).toBeVisible();
  // Hand-picked in the seed: eraser and sharpener.
  await expect(together.getByTestId('product-card').nth(0)).toContainText('Eraser');
  await expect(together.getByTestId('product-card').nth(1)).toContainText('Sharpener');
  await expect(
    page.getByTestId('similar-products').getByTestId('product-card').first(),
  ).toBeVisible();
  // A product shows up in one row only, and never the product itself.
  const names = await page
    .locator('[data-testid$="-products"] h3, [data-testid="frequently-bought"] h3')
    .allTextContents();
  expect(new Set(names).size).toBe(names.length);
  expect(names).not.toContain('HB Pencils (pack of 10)');
});
