import { expect, test } from '@playwright/test';
import { panelLink, staffLogin } from './helpers';

test.skip(({ isMobile }) => isMobile, 'changes the shop-wide banner: desktop only');

/** Back-to-school season (D-191): banner on, countdown on the shop, progress per class. */
test('admins run the back-to-school countdown and see school progress', async ({ page }) => {
  test.setTimeout(90_000);
  await staffLogin(page, 'admin@penpencil.test', '/admin');
  await panelLink(page, 'Back to school');
  await expect(page).toHaveURL(/\/admin\/season/);
  const future = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
  const from = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const toggle = page.getByLabel('Show the countdown banner');
  try {
    await toggle.check();
    await page.getByLabel('Schools reopen on').fill(future);
    await page.getByLabel('Count orders placed from').fill(from);
    await page.getByRole('button', { name: 'Save season' }).click();
    await expect(page.getByText('Season saved')).toBeVisible();
    await expect(
      page.getByTestId('season-progress').or(page.getByText(/No families/)),
    ).toBeVisible();

    await page.goto('/booklists');
    const banner = page.getByTestId('season-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/\d+ days to go/);
  } finally {
    await page.goto('/admin/season');
    await page.getByLabel('Show the countdown banner').uncheck();
    await page.getByRole('button', { name: 'Save season' }).click();
    await expect(page.getByText('Season saved')).toBeVisible();
  }
});
