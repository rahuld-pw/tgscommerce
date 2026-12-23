import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { staffLogin } from './helpers';

/** Store and agent performance (D-171): admins see every store, managers their own. */
test('admin reports and the store manager’s performance page', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/admin/reports');
  await page.goto('/admin/reports?kind=storeperf');
  await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
  await expect(page.getByText(/median hours from confirmed to ready/)).toBeVisible();
  const csv = await page.request.get('/admin/reports/csv?kind=agentperf');
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain('First attempt %');

  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  const [north] = (await h.db.execute(
    sql`select id from locations where code = 'GK-BLR-N'`,
  )) as unknown as { id: string }[];
  await h.close();
  await page.context().clearCookies();
  await staffLogin(page, 'manager.gk-blr-n@gurukulam.test', `/store/${north!.id}/performance`);
  await expect(page.getByTestId('store-performance')).toBeVisible();
  await expect(page.getByTestId('agent-performance')).toBeVisible();

  await page.context().clearCookies();
  await staffLogin(page, 'staff.gk-blr-n@gurukulam.test', `/store/${north!.id}/performance`);
  await expect(
    page.getByText('Only the store manager or an admin can see this page.'),
  ).toBeVisible();
});
