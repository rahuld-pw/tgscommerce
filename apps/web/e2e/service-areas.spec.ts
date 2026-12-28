import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { staffLogin } from './helpers';
// D-200: radius rows can be removed one by one or all at once.
test('radius rows can be removed', async ({ page, isMobile }) => {
  test.skip(isMobile);
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  const [l] = (await h.db.execute(
    sql`select id::text from locations where code = 'GK-BLR-N'`,
  )) as unknown as { id: string }[];
  await h.close();
  await staffLogin(page, 'admin@penpencil.test', `/admin/locations/${l!.id}`);
  // The Shiprocket pickup address name is saved with the location.
  const ref = page.getByLabel('Courier pickup address name');
  await ref.fill('Bengaluru North Store');
  await ref.locator('xpath=ancestor::form').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/saved/i).first()).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Courier pickup address name')).toHaveValue('Bengaluru North Store');
  await page.getByLabel('Courier pickup address name').fill('');
  await page
    .getByLabel('Courier pickup address name')
    .locator('xpath=ancestor::form')
    .getByRole('button', { name: 'Save' })
    .click();

  await page.getByLabel('Radius (km)').fill('15');
  await page.getByRole('button', { name: 'Generate' }).click();
  await expect(page.getByText(/pincodes within the radius/)).toBeVisible();
  const rows = page.locator('tbody tr').filter({ has: page.getByText('radius', { exact: true }) });
  await expect(rows.first()).toBeVisible();
  const before = await rows.count();
  await rows.first().getByRole('button', { name: 'Remove' }).click();
  await expect(rows).toHaveCount(before - 1);
  await page.getByRole('button', { name: 'Remove all radius pincodes' }).click();
  await expect(rows).toHaveCount(0);
  await page.reload();
  await expect(rows).toHaveCount(0);
});

test('the courier page says where courier accounts are connected', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await staffLogin(page, 'admin@penpencil.test', '/admin/couriers');
  const box = page.getByTestId('courier-accounts');
  await expect(box).toContainText('No courier account is connected');
  await box.getByRole('link', { name: 'Manage courier accounts' }).click();
  await expect(page).toHaveURL(/\/admin\/integrations/);
});
