import { expect, test } from '@playwright/test';
import { customerLogin, freshPhone, staffLogin, unique } from './helpers';

// These tests switch shop-wide content on and off, so run them once (desktop) rather than
// in both projects at the same time.
test.skip(({ isMobile }) => isMobile, 'shared shop content: desktop only');

test('admin adds a hero slide and a sponsored product; the home page shows them', async ({
  page,
}) => {
  const title = `Slide ${unique()}`;
  await staffLogin(page, 'admin@gurukulam.test', '/admin/marketing');
  await page.getByRole('link', { name: 'New slide' }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Link (a page on this shop)').fill('/c/books');
  await page.getByLabel('Colour').selectOption({ label: 'Rose' });
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/admin\/marketing\/slides\/[0-9a-f-]{36}$/);

  // A link off the site is refused.
  await page.getByLabel('Link (a page on this shop)').fill('https://example.com');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('form-status')).toContainText('path on this site');
  await page.getByLabel('Link (a page on this shop)').fill('/c/books');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('form-status')).toContainText('Saved');
  const slideUrl = page.url();

  await page.goto('/admin/marketing');
  const add = page
    .getByRole('button', { name: 'Add promoted product' })
    .locator('xpath=ancestor::form');
  await add
    .getByLabel('Featured product')
    .selectOption({ label: 'School Atlas (Physical & Political)' });
  await add.getByLabel('Brand (optional)').fill('Atlas Co');
  await page.getByRole('button', { name: 'Add promoted product' }).click();
  const row = page.getByTestId('sponsored-table').getByRole('row').filter({ hasText: 'Atlas Co' });
  await expect(row).toHaveCount(1);

  await page.goto('/');
  await expect(page.getByTestId('hero-slide').filter({ hasText: title })).toHaveCount(1);
  await expect(
    page.getByTestId('sponsored-card').filter({ hasText: 'School Atlas' }),
  ).toContainText('Promoted · Atlas Co');

  // The app reads the same content from REST.
  const api = await page.request.get('/api/v1/home?pincode=560001');
  expect(api.ok()).toBe(true);
  const home = (await api.json()) as {
    slides: { title: string; theme: string; link: string }[];
    promoted: { name: string; sponsor: string | null; pricePaise: number }[];
  };
  expect(home.slides.find((s) => s.title === title)).toMatchObject({
    theme: 'rose',
    link: '/c/books',
  });
  const atlas = home.promoted.find((p) => p.name.startsWith('School Atlas'));
  expect(atlas?.sponsor).toBe('Atlas Co');
  expect(atlas?.pricePaise).toBeGreaterThan(0);

  // Clean up: remove both again.
  await page.goto('/admin/marketing');
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(row).toHaveCount(0);
  await page.goto(slideUrl);
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL(/\/admin\/marketing$/);
  await page.goto('/');
  await expect(page.getByTestId('hero-slide').filter({ hasText: title })).toHaveCount(0);
});

test('a pop-up for customers shows once with its coupon code', async ({ page, browser }) => {
  const name = `Popup ${unique()}`;
  await staffLogin(page, 'admin@gurukulam.test', '/admin/marketing/popups/new');
  await page.getByLabel('Internal name').fill(name);
  await page.getByLabel('Title', { exact: true }).fill('Family offer');
  await page.getByLabel('Coupon code to show').fill('gurukulam10');
  await page.getByLabel('When to show').selectOption('load');
  await page.getByLabel('How often').selectOption('once');
  await page.getByLabel('Who sees it').selectOption('customers');
  await page.getByLabel('Where', { exact: true }).selectOption('home');
  await page.getByLabel('Priority (higher first)').fill('999');
  await page.getByText('Active', { exact: true }).click();
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/admin\/marketing\/popups\/[0-9a-f-]{36}$/);
  const popupUrl = page.url();

  try {
    // A guest does not see a customers-only pop-up.
    const guest = await browser.newPage();
    await guest.goto('/');
    await guest.waitForTimeout(1500);
    await expect(guest.getByTestId('marketing-popup')).toHaveCount(0);
    await guest.close();

    const shopper = await browser.newPage();
    await shopper.goto('/login');
    await customerLogin(shopper, freshPhone());
    await expect(shopper).toHaveURL(/\/account$/);
    await shopper.goto('/');
    const popup = shopper.getByTestId('marketing-popup');
    await expect(popup).toBeVisible();
    await expect(popup.getByRole('heading', { name: 'Family offer' })).toBeVisible();
    await expect(popup.getByTestId('popup-coupon')).toHaveText('GURUKULAM10');
    await shopper.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    // "Once per visitor": not again on the next visit.
    await shopper.reload();
    await shopper.waitForTimeout(1500);
    await expect(shopper.getByTestId('marketing-popup')).toHaveCount(0);
    await shopper.close();
  } finally {
    await page.goto(popupUrl);
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page).toHaveURL(/\/admin\/marketing$/);
  }
});
