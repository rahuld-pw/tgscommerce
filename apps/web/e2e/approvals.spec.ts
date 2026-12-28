import { expect, test } from '@playwright/test';
import { panelLink, staffLogin, unique } from './helpers';

test.skip(({ isMobile }) => isMobile, 'admin flow: desktop only');

/** Second-admin approvals (D-193): a deep discount waits; the asker can only withdraw it. */
test('a deep offer waits for a second admin and the asker can withdraw it', async ({ page }) => {
  const id = unique();
  await staffLogin(page, 'admin@penpencil.test', '/admin/offers');
  await page.getByRole('link', { name: 'New offer campaign' }).click();
  await page.getByLabel('Name').fill(`E2E deep ${id}`);
  const start = new Date(Date.now() + 30 * 86_400_000 + 330 * 60_000).toISOString().slice(0, 16);
  await page.getByLabel('Starts (IST) 1').fill(start);
  await page.getByLabel('Value (% or ₹) 1').fill('60');
  await page.getByLabel('Applies to').fill('sku: watercolours');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByTestId('form-status')).toContainText('another admin must approve');
  await expect(page).toHaveURL(/\/admin\/offers\/new/);

  await panelLink(page, 'Approvals');
  const row = page.getByTestId('approval-row').filter({ hasText: `E2E deep ${id}` });
  await expect(row).toBeVisible();
  await expect(row).toContainText('another admin must decide');
  await expect(row.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Withdraw' }).click();
  await expect(page.getByTestId('approval-row').filter({ hasText: `E2E deep ${id}` })).toHaveCount(
    0,
  );
  await page.goto('/admin/approvals?tab=done');
  await expect(
    page.getByTestId('approval-row').filter({ hasText: `E2E deep ${id}` }),
  ).toContainText('Withdrawn');
});
