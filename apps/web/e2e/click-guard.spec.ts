import { expect, test } from '@playwright/test';
import { choosePincode, staffLogin } from './helpers';

/** The global click guard (components/activity): a double click does the work once. */
test('a double click adds to the cart once', async ({ page }) => {
  await page.goto('/');
  await choosePincode(page, '560094');
  await page.goto('/p/uniform-shirt');
  const add = page.getByTestId('add-to-cart');
  await add.getByLabel(/Pickup at Gurukulam School, Bengaluru North/).check();
  await add.getByRole('button', { name: 'Add to cart' }).dblclick();
  await expect(page.getByTestId('cart-status')).toContainText('Added to cart');
  await expect(page.getByTestId('cart-count')).toHaveText('1');
  // Ready for the next click once the work is done.
  await expect(add.getByRole('button', { name: 'Add to cart' })).not.toHaveAttribute(
    'aria-busy',
    'true',
  );
});

test('a double click on an admin form saves once', async ({ page }) => {
  const note = `guard-${Date.now()}`;
  await staffLogin(page, 'admin@gurukulam.test', '/admin/credits');
  await page.getByLabel('Amount (₹)').fill('10');
  await page.getByLabel('Note (who it is for, why)').fill(note);
  await page.getByRole('button', { name: 'Issue' }).dblclick();
  await expect(page).toHaveURL(/\/admin\/credits\/[0-9a-f-]{36}\?new=1$/);
  await page.goto(`/admin/credits?q=${note}`);
  await expect(page.getByTestId('credits').locator('tbody tr')).toHaveCount(1);
});
