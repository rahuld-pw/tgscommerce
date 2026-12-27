import { expect, test } from '@playwright/test';
import { customerLogin, freshPhone, staffLogin } from './helpers';

test('instant search suggests products as you type (D-187)', async ({ page }) => {
  await page.goto('/');
  const box = page.getByRole('combobox').first();
  await box.fill('penc');
  const list = page.getByTestId('search-suggestions');
  await expect(list).toBeVisible();
  await expect(list.getByRole('option', { name: /HB Pencils/ })).toBeVisible();
  await list.getByRole('option', { name: /HB Pencils/ }).click();
  await expect(page).toHaveURL(/\/p\/pencils-hb/);
});

test('gallery, recently viewed and compare (D-187)', async ({ page }) => {
  await page.goto('/p/pencils-hb');
  await expect(page.getByTestId('product-gallery')).toBeVisible();
  await page.getByTestId('compare-toggle').click();
  await page.goto('/p/atlas');
  await expect(page.getByTestId('recently-viewed')).toContainText('HB Pencils');
  await page.getByTestId('compare-toggle').click();
  const tray = page.getByTestId('compare-tray');
  await expect(tray).toBeVisible();
  await tray.getByRole('link', { name: 'Compare now' }).click();
  const table = page.getByTestId('compare-table');
  await expect(table).toContainText('HB Pencils');
  await expect(table).toContainText('School Atlas');
});

test('kit finder: school, class, list (D-187)', async ({ page }) => {
  await page.goto('/kit-finder');
  await page.getByTestId('finder-schools').getByRole('link').first().click();
  await expect(page.getByTestId('finder-classes')).toBeVisible();
  await page.getByTestId('finder-classes').getByRole('link').first().click();
  await expect(page.getByTestId('finder-result')).toBeVisible();
});

test.describe('prizes', () => {
  // Turns the shop-wide wheel on and off: desktop only.
  test.skip(({ isMobile }) => isMobile, 'shared shop settings: desktop only');

  test('admin turns on the wheel; a shopper spins once and gets a code (D-187)', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const admin = await browser.newPage();
    await staffLogin(admin, 'admin@gurukulam.test', '/admin/deals');
    const toggle = async (on: boolean) => {
      await admin.goto('/admin/deals');
      const box = admin.getByLabel('Spin-the-wheel pop-up for signed-in shoppers');
      if (on) await box.check();
      else await box.uncheck();
      await admin.getByRole('button', { name: 'Save' }).click();
      await expect(admin.getByTestId('form-status')).toContainText('Saved');
    };
    await toggle(true);
    try {
      const page = await browser.newPage();
      await customerLogin(page, freshPhone(), '/?spin=1');
      const wheel = page.getByTestId('spin-wheel');
      await expect(wheel).toBeVisible({ timeout: 10_000 });
      await wheel.getByRole('button', { name: 'Spin the wheel' }).click();
      await expect(wheel.getByText(/WIN-[0-9A-F]{8}|Better luck next time/)).toBeVisible({
        timeout: 15_000,
      });
      await page.close();
    } finally {
      await toggle(false);
      await admin.close();
    }
  });
});
