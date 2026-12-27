import { expect, test } from '@playwright/test';

test('store pages show hours, map, directions and stock (D-188)', async ({ page }) => {
  await page.goto('/stores');
  await expect(page.getByTestId('store-list').first()).toBeVisible();
  await page.getByRole('link', { name: 'View store' }).first().click();
  await expect(page).toHaveURL(/\/stores\/gk-/);
  await expect(page.getByTestId('open-state')).toBeVisible();
  await expect(page.getByTestId('store-hours')).toContainText('Monday');
  await expect(page.getByTestId('store-directions')).toHaveAttribute(
    'href',
    /google\.com\/maps\/dir/,
  );
  await expect(page.getByTestId('store-map')).toHaveAttribute('src', /openstreetmap\.org/);
  await expect(page.getByTestId('store-queue')).toBeVisible();
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(ld.some((x) => x.includes('"Store"'))).toBe(true);
});
