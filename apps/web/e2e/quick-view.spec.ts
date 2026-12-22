import { expect, test } from '@playwright/test';
import { choosePincode } from './helpers';

test('quick view shows a product in a modal and adds it to the cart', async ({ page }) => {
  await page.goto('/');
  await choosePincode(page, '560094');
  await page.goto('/c/writing');
  const card = page.getByTestId('product-card').filter({ hasText: 'Pencil Box' });
  await card.hover();
  await card.getByRole('button', { name: 'Quick view: Pencil Box' }).click();
  const dialog = page.getByTestId('quick-view-dialog');
  await expect(dialog.getByRole('heading', { name: 'Pencil Box' })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'See full details' })).toHaveAttribute(
    'href',
    '/p/pencil-box',
  );
  // Adding closes the modal and opens the cart drawer with the line.
  await dialog.getByRole('button', { name: 'Add to cart' }).click();
  const drawer = page.getByTestId('cart-drawer');
  await expect(drawer.getByTestId('drawer-line').filter({ hasText: 'Pencil Box' })).toBeVisible();
  await expect(dialog).toBeHidden();
  // Tidy up so other tests start with an empty cart.
  await drawer
    .getByTestId('drawer-line')
    .filter({ hasText: 'Pencil Box' })
    .getByRole('button', { name: /Remove/ })
    .click();
  await expect(drawer.getByTestId('drawer-empty')).toBeVisible();
});

test('quick view closes with Escape', async ({ page }) => {
  await page.goto('/c/writing');
  const card = page.getByTestId('product-card').filter({ hasText: 'Pencil Box' });
  await card.hover();
  await card.getByRole('button', { name: 'Quick view: Pencil Box' }).click();
  const dialog = page.getByTestId('quick-view-dialog');
  await expect(dialog.getByRole('heading', { name: 'Pencil Box' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
