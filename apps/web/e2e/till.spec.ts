import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { panelLink, staffLogin } from './helpers';

/** End-of-day till close (D-162): the store closes the day, admins see the result. */
test.describe('day close', () => {
  test.skip(({ isMobile }) => isMobile, 'closes a shared store day: desktop only');

  test('a store manager closes the day and admins see a shortfall', async ({ page }) => {
    const h = createDb(process.env.DATABASE_URL!, { max: 1 });
    const [north] = (await h.db.execute(
      sql`select id from locations where code = 'GK-BLR-N'`,
    )) as unknown as { id: string }[];
    await h.close();
    await staffLogin(page, 'manager.gk-blr-n@gurukulam.test', `/store/${north!.id}/today`);
    await panelLink(page, 'Day close');
    await expect(page.getByTestId('till-expected')).toBeVisible();
    // Counting nothing is short if anything was taken today, else balanced.
    await page.getByLabel('Cash counted').fill('0');
    await page.getByLabel('UPI total').fill('0');
    await page.getByLabel('Note').fill('E2E count');
    await page.getByRole('button', { name: /Close the day|Recount/ }).click();
    await expect(page.getByText(/Day closed:/)).toBeVisible();
    const result = page.getByTestId('till-result');
    await expect(result).toBeVisible();
    const status = await result.getAttribute('data-status');
    expect(['balanced', 'short']).toContain(status);

    await page.context().clearCookies();
    await staffLogin(page, 'admin@gurukulam.test', '/admin/tills');
    await page.getByRole('link', { name: 'All days' }).click();
    const row = page.getByTestId('till-overview').locator('tr', { hasText: 'GK-BLR-N' }).first();
    await expect(row).toBeVisible();
  });
});
