import { expect, test } from '@playwright/test';
import { panelLink, staffLogin } from './helpers';

/** Campaigns (D-189): an admin writes one, sees the group size, tests it and sends it. */
test.skip(({ isMobile }) => isMobile, 'admin flow: desktop only');

test('admins create, test and send a campaign', async ({ page }) => {
  await staffLogin(page, 'admin@penpencil.test', '/admin');
  await panelLink(page, 'Campaigns');
  await page.getByRole('link', { name: 'New campaign' }).click();
  const name = `E2E campaign ${Date.now()}`;
  await page.getByLabel('Name (only admins see it)').fill(name);
  await page.getByLabel('Title (email subject, push heading)').fill('Class lists are live');
  await page.getByLabel('Message').fill('Order your full class list in one tap.');
  await page.getByLabel('Link to a page on the shop').fill('/booklists');
  await page.getByRole('button', { name: 'Save campaign' }).click();
  await expect(page).toHaveURL(/\/admin\/campaigns\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('campaign-audience')).toContainText(/\d+/);
  await page.getByRole('button', { name: 'Send a test to me' }).click();
  await expect(page.getByText(/Test queued|linked provider/)).toBeVisible();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('This campaign has gone out')).toBeVisible();
  await page.goto('/admin/campaigns');
  await expect(
    page.getByTestId('campaign-list').getByRole('row', { name: new RegExp(name) }),
  ).toContainText('Sent');
});
