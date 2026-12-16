import { expect, test } from '@playwright/test';

test('footer links to the privacy policy and terms, with settings filled in', async ({ page }) => {
  await page.goto('/');
  const footer = page.locator('footer');
  await footer.getByRole('link', { name: 'Privacy policy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Grievance officer' })).toBeVisible();
  await expect(page.getByRole('note')).toContainText('Draft');

  await page.locator('footer').getByRole('link', { name: 'Terms of use' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Terms of use' })).toBeVisible();
  // Pickup expiry and return window come from settings, not hard-coded text.
  await expect(page.getByText(/collected within \d+ days/)).toBeVisible();
  await expect(page.getByText(/requested within \d+ days/)).toBeVisible();
});
