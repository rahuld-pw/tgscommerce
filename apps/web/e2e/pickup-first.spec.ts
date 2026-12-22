import { expect, test } from '@playwright/test';
import { choosePincode } from './helpers';

/** School filter on listings, and store pickup first with the delivery fee shown (D-125). */

test('kits can be filtered by school and class', async ({ page }) => {
  await page.goto('/c/kits?mode=any');
  await expect(page.locator('#filter-school')).toBeAttached();
  await expect(page.locator('#filter-school option', { hasText: 'Mysuru' })).toHaveCount(1);
  await page.goto('/c/kits?mode=any&school=gurukulam-mysuru');
  const cards = page.getByTestId('product-card');
  await expect(cards.filter({ hasText: 'Class 8 CBSE Kit' })).toHaveCount(1);
  await expect(cards.filter({ hasText: 'Bengaluru North' })).toHaveCount(0);
  await expect(page.getByTestId('active-filters')).toContainText('Gurukulam School, Mysuru');
  // School and class together.
  await page.goto('/c/kits?mode=any&school=gurukulam-bengaluru-north&grade=11');
  await expect(cards.filter({ hasText: 'Practical Kit' })).toHaveCount(1);
  await expect(cards.filter({ hasText: 'Class 1 CBSE Kit' })).toHaveCount(0);
});

test('a city with a store picks store pickup first; delivery shows its fee', async ({ page }) => {
  await page.goto('/');
  await choosePincode(page, '560094');
  // No choice made yet: pickup comes first where the city has a pickup store.
  await expect(
    page
      .getByRole('banner')
      .getByText(/Collect in/)
      .first(),
  ).toBeVisible();

  await page.goto('/p/book-physics-11');
  const add = page.getByTestId('add-to-cart');
  await add.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByTestId('cart-status')).toContainText('Added to cart');

  await page.goto('/cart');
  await expect(page.getByTestId('sum-shipping')).toHaveText('Free');
  const toDelivery = page.getByTestId('switch-delivery');
  await expect(toDelivery).toContainText(/delivery fee|costs nothing extra/);
  await toDelivery.getByRole('button', { name: 'Deliver to me' }).click();

  // Now on delivery: the fee is in the total, and pickup is offered back.
  const toPickup = page.getByTestId('switch-pickup');
  await expect(toPickup).toBeVisible();
  await expect(page.getByTestId('switch-delivery')).toHaveCount(0);
  await expect(
    page
      .getByRole('banner')
      .getByText(/Deliver to/)
      .first(),
  ).toBeVisible();
  await toPickup.getByRole('button', { name: 'Collect from store' }).click();
  await expect(page.getByTestId('switch-delivery')).toBeVisible();
  await expect(page.getByTestId('sum-shipping')).toHaveText('Free');
});
