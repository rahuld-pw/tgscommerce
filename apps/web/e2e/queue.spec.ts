import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { panelLink, staffLogin } from './helpers';

/** Pickup desk queue tokens (D-164): the desk gives a token, calls it and serves it. */
test.describe('pickup queue', () => {
  test.skip(({ isMobile }) => isMobile, 'changes a shared store queue: desktop only');

  test('staff give a walk-in token, call it and mark it served', async ({ page, context }) => {
    const h = createDb(process.env.DATABASE_URL!, { max: 1 });
    const [north] = (await h.db.execute(
      sql`select id from locations where code = 'GK-BLR-N'`,
    )) as unknown as { id: string }[];
    // Start from an empty queue so "Call next" picks this token.
    await h.db.execute(
      sql`update queue_tokens set status = 'skipped' where location_id = ${north!.id} and status = 'waiting'`,
    );
    await h.close();
    await staffLogin(page, 'staff.gk-blr-n@gurukulam.test', `/store/${north!.id}/today`);
    await panelLink(page, 'Queue');
    await expect(page.getByTestId('store-queue')).toBeVisible();

    await page.getByLabel('Name (optional)').fill('E2E walk-in');
    await page.getByRole('button', { name: 'Give a token' }).click();
    const issued = page.getByText(/Token \d+ given\./);
    await expect(issued).toBeVisible();
    const no = (await issued.textContent())!.match(/Token (\d+)/)![1]!;
    await expect(page.getByTestId('queue-waiting').locator(`tr[data-token="${no}"]`)).toBeVisible();

    await page.getByLabel('Counter').fill('Desk 2');
    await page.getByRole('button', { name: 'Call next' }).click();
    await expect(page.getByText(`Calling token ${no}.`)).toBeVisible();
    const row = page.getByTestId('queue-serving').locator(`tr[data-token="${no}"]`);
    await expect(row).toContainText('Desk 2');

    // The waiting-area screen shows it.
    const screen = await context.newPage();
    await screen.goto(`/store/${north!.id}/queue/display`);
    await expect(screen.getByTestId('queue-now').filter({ hasText: no })).toContainText(
      'Please go to Desk 2',
    );
    await screen.close();

    await row.getByRole('button', { name: 'Served' }).click();
    await expect(page.getByTestId('queue-done').locator(`tr[data-token="${no}"]`)).toContainText(
      'Served',
    );
  });
});
