import { expect, test } from '@playwright/test';
import { choosePincode, staffLogin } from './helpers';

/**
 * Share a class list on WhatsApp (D-169): the shop (or a school) copies a short link with the
 * item list; a parent opening it fills the cart in one tap.
 */
test('a shared class list fills the cart in one tap', async ({ page, request }) => {
  test.setTimeout(90_000);
  await staffLogin(page, 'admin@gurukulam.test', '/admin/booklists');
  const row = page.getByTestId('share-list-row').filter({ hasText: 'Class 1' }).first();
  await expect(row).toBeVisible();
  const buttons = row.getByTestId('share-buttons');
  const url = (await buttons.getAttribute('data-share-url'))!;
  expect(url).toMatch(/\/l\/[A-Z2-9]{7}$/);
  const wa = await buttons.getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href');
  const text = new URL(wa!).searchParams.get('text')!;
  expect(text).toContain('Class 1');
  expect(text).toMatch(/Required items: ₹/);
  expect(text).toContain(url);

  // A link preview is redirected too, but not counted.
  const path = new URL(url).pathname;
  const preview = await request.get(path, {
    headers: { 'User-Agent': 'WhatsApp/2.23.20.0 A' },
    maxRedirects: 0,
  });
  expect(preview.status()).toBe(303);
  expect(preview.headers().location).toMatch(/\/booklists\/[0-9a-f-]{36}\?shared=1$/);

  // A parent with no account opens the link.
  await page.context().clearCookies();
  const guest = page;
  await guest.goto('/');
  await choosePincode(guest, '560094');
  await guest.goto(path);
  await expect(guest).toHaveURL(/\/booklists\/[0-9a-f-]+\?shared=1$/);
  const banner = guest.getByTestId('shared-list');
  await expect(banner).toContainText('A class list was shared with you');
  await banner.getByRole('button', { name: /Add all \d+ items to my cart/ }).click();
  await expect(guest).toHaveURL(/\/cart$/);
  await expect(guest.getByTestId('cart-line').first()).toBeVisible();

  // Unknown codes go to the list of class lists.
  const bad = await request.get('/l/ZZZZZZZ', { maxRedirects: 0 });
  expect(bad.headers().location).toMatch(/\/booklists$/);
});
