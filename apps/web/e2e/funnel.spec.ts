import { expect, test } from '@playwright/test';
import { panelLink, staffLogin } from './helpers';

test.skip(({ isMobile }) => isMobile, 'one browser is enough for the report');

/** Shopping funnel (D-192): a shopper's visit and product view reach the admin report. */
test('the shop counts visits and product views in the funnel report', async ({ browser, page }) => {
  const shopper = await browser.newContext();
  const s = await shopper.newPage();
  let beacons = 0;
  s.on('requestfinished', (r) => {
    if (r.url().endsWith('/api/v1/funnel')) beacons++;
  });
  await s.goto('/');
  await s.goto('/p/pencils-hb');
  // Visit + product view (sendBeacon bodies are not visible to Playwright, so count requests).
  await expect.poll(() => beacons).toBeGreaterThanOrEqual(2);
  await shopper.close();

  await staffLogin(page, 'admin@penpencil.test', '/admin');
  await panelLink(page, 'Shopping funnel');
  await expect(page).toHaveURL(/\/admin\/funnel/);
  const steps = page.getByTestId('funnel-steps');
  await expect(steps).toBeVisible();
  await expect(steps).toContainText('Viewed a product');
  await page.getByLabel('Device').selectOption('desktop');
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page).toHaveURL(/device=desktop/);
  await expect(page.getByTestId('funnel-steps')).toBeVisible();
});
