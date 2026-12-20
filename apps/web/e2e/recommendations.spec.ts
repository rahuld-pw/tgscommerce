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
  await drawer.getByRole('button', { name: 'Close cart' }).click();

  // The card now shows the count with − and +.
  await expect(eraser.getByTestId('quick-qty')).toHaveText('1 in cart');
  await eraser.getByRole('button', { name: /One more Dust-free Eraser/ }).click();
  await expect(eraser.getByTestId('quick-qty')).toHaveText('2 in cart');
  await expect(drawer).toBeHidden();
  await eraser.getByRole('button', { name: /One fewer Dust-free Eraser/ }).click();
  await expect(eraser.getByTestId('quick-qty')).toHaveText('1 in cart');
  // The count survives a reload (it comes from the server).
  await page.reload();
  await expect(eraser.getByTestId('quick-qty')).toHaveText('1 in cart');
  await eraser.getByRole('button', { name: /One fewer Dust-free Eraser/ }).click();
  await expect(
    eraser.getByRole('button', { name: /Add Dust-free Eraser .* to cart/ }),
  ).toBeVisible();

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

test('REST: recommendations and the card stepper endpoints the app uses', async ({ request }) => {
  const rec = await request.get('/api/v1/products/pencils-hb/recommendations?pincode=560094');
  expect(rec.ok()).toBeTruthy();
  const body = (await rec.json()) as {
    recommendations: { crossSell: { name: string; quickAddSkuId: string | null }[] };
  };
  expect(body.recommendations.crossSell.map((p) => p.name)).toContain(
    'Dust-free Eraser (pack of 5)',
  );
  const skuId = body.recommendations.crossSell.find((p) => p.quickAddSkuId)!.quickAddSkuId!;

  const add = await request.post('/api/v1/cart/quick', {
    data: { skuId, op: 'add', pincode: '560094' },
  });
  expect(add.ok()).toBeTruthy();
  const added = (await add.json()) as { quantities: Record<string, number>; cartToken: string };
  expect(added.quantities[skuId]).toBe(1);
  const headers = { 'x-cart-token': added.cartToken };
  await request.post('/api/v1/cart/quick', { data: { skuId, op: 'add' }, headers });
  const q = (await (await request.get('/api/v1/cart/quantities', { headers })).json()) as {
    quantities: Record<string, number>;
  };
  expect(q.quantities[skuId]).toBe(2);
  const bad = await request.post('/api/v1/cart/quick', {
    data: { skuId, op: 'add', pincode: '999999' },
    headers,
  });
  expect(bad.status()).toBe(422);
});
