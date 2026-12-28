import { expect, test } from '@playwright/test';
import { staffLogin } from './helpers';

test.skip(({ isMobile }) => isMobile, 'admin page, desktop only');

test('admins add pincodes by hand and from a CSV (D-199)', async ({ page }) => {
  await staffLogin(page, 'admin@penpencil.test', '/admin/pincodes');
  const form = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Save pincode' }) });
  await page.locator('#pc-pincode').fill('899101');
  await form.getByLabel('City').fill('Bengaluru');
  await form.getByLabel('State').fill('Karnataka');
  await form.getByLabel('Latitude').fill('13.01');
  await form.getByLabel('Longitude').fill('77.6');
  await page.getByRole('button', { name: 'Save pincode' }).click();
  await expect(page.getByTestId('form-status').first()).toContainText('Saved 899101');

  await page.getByLabel('Pincode CSV file').setInputFiles({
    name: 'pins.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'pincode,city,state,latitude,longitude\n899102,Bengaluru,Karnataka,13.02,77.61\n',
    ),
  });
  await page.getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByText('Saved 1 pincodes (1 with a map position)')).toBeVisible();

  await page.goto('/admin/pincodes?q=8991');
  await expect(page.getByTestId('pincode-table')).toContainText('899101');
  await expect(page.getByTestId('pincode-table')).toContainText('899102');
});
