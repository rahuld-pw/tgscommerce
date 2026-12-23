import { expect, test } from '@playwright/test';
import { panelLink, staffLogin } from './helpers';

/** Daily payment check (D-161): an admin runs it now and sees the result. */
test('admins run the payment check and see the result', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await panelLink(page, 'Payment check');
  await expect(page).toHaveURL(/\/admin\/payment-check$/);
  await page.getByRole('button', { name: 'Run now' }).click();
  await expect(page.getByText(/Check finished:/)).toBeVisible();
  const detail = page.getByTestId('payment-check');
  await expect(detail).toBeVisible();
  // The fake provider cannot list payments, so only our own records are checked.
  await expect(detail).toContainText('Our records only');
  await expect(page.getByTestId('payment-checks').locator('tbody tr').first()).toBeVisible();
});
