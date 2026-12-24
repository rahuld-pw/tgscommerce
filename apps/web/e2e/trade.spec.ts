import { expect, type Page, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { customerLogin, freshPhone, logout, staffLogin, unique } from './helpers';

/**
 * Purchase orders (D-178), write-offs (D-179), bulk quotes (D-180), wishlists (D-181) and reviews
 * (D-182). Desktop only: these change shared stock and catalogue ratings.
 */
test.skip(({ isMobile }) => isMobile, 'shared stock: desktop only');

async function ids() {
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  const [r] = (await h.db.execute(sql`
    select (select id from locations where code = 'GK-BLR-N') as north,
           (select id from skus where sku_code = 'PENCILS-HB') as pencils`)) as unknown as {
    north: string;
    pencils: string;
  }[];
  await h.close();
  return r!;
}

async function setReorder(page: Page, north: string, skuId: string, level: number) {
  await page.goto(`/store/${north}/sku/${skuId}`);
  await page.getByLabel('Reorder level').fill(String(level));
  await page.getByRole('button', { name: 'Save reorder level' }).click();
  await expect(page.getByTestId('form-status').first()).toBeVisible();
}

test('a manager orders from a supplier, books the delivery and closes the order', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { north, pencils } = await ids();
  await staffLogin(page, 'manager.gk-blr-n@gurukulam.test', '/store');
  await setReorder(page, north, pencils, 500);
  try {
    await page.goto(`/store/${north}/purchase-orders`);
    const group = page.getByTestId('po-suggestion').filter({ hasText: 'PENCILS-HB' });
    await expect(group).toBeVisible();
    // Order only the pencils from this supplier.
    for (const input of await group.locator('input[name^="qty:"]').all()) {
      const name = await input.getAttribute('name');
      await input.fill(name === `qty:${pencils}` ? '12' : '0');
    }
    await group.getByLabel('Supplier name').fill(`Supplier ${unique()}`);
    await group.getByRole('button', { name: 'Create purchase order' }).click();
    await expect(page.getByTestId('po-detail')).toBeVisible();
    await expect(page.getByTestId('po-status')).toHaveText('Draft');
    const pdf = await page.request.get(`${page.url()}/pdf`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toContain('application/pdf');

    await page.getByRole('button', { name: 'Mark as sent' }).click();
    await expect(page.getByTestId('po-status')).toHaveText('Sent');
    await page.getByLabel(/^Arrived PENCILS-HB/).fill('5');
    await page.getByLabel('Supplier invoice no.').fill('INV-E2E');
    await page.getByRole('button', { name: 'Book goods received' }).click();
    await expect(page.getByTestId('po-status')).toHaveText('Partly received');
    await expect(page.getByText(/5 units \(INV-E2E\)/)).toBeVisible();
    await page.getByRole('button', { name: 'Close the order' }).click();
    await expect(page.getByTestId('po-status')).toHaveText('Received');
  } finally {
    await setReorder(page, north, pencils, 0);
  }
});

test('staff ask to write off damaged stock and the manager approves it', async ({ page }) => {
  test.setTimeout(90_000);
  const { north } = await ids();
  const note = `crushed ${unique()}`;
  await staffLogin(page, 'staff.gk-blr-n@gurukulam.test', '/store');
  await page.goto(`/store/${north}/write-offs`);
  await page.getByLabel('Item code').fill('PENCILS-HB');
  await page.getByLabel('Units').fill('1');
  await page.locator('select[name=reason]').selectOption('damaged');
  await page.getByLabel('What happened').fill(note);
  await page.getByRole('button', { name: 'Ask to write off' }).click();
  await expect(page.getByTestId('form-status').first()).toContainText('Sent to the store manager');
  await logout(page);

  await staffLogin(page, 'manager.gk-blr-n@gurukulam.test', '/store');
  await page.goto(`/store/${north}/write-offs`);
  const row = page.getByTestId('write-off-pending').filter({ hasText: note });
  await row.getByRole('button', { name: 'Approve' }).click();
  await expect(
    page.getByTestId('write-off-row').filter({ hasText: 'PENCILS-HB' }).first(),
  ).toContainText('Approved');
  await logout(page);
  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await page.goto('/admin/write-offs');
  await expect(page.getByTestId('write-off-total')).toBeVisible();
});

test('a school asks for a bulk quote, the admin prices it and the school orders on account', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const phone = freshPhone();
  const school = `Green Valley ${unique()}`;
  await customerLogin(page, phone, '/p/pencils-hb');
  await expect(page.getByRole('heading', { level: 1, name: /pencil/i })).toBeVisible();
  await page.goto('/cart');
  // Put one SKU in the cart through the quick cart API, then ask for a quote.
  const add = await page.request.post('/api/v1/cart/quick', {
    data: { skuId: (await ids()).pencils, pincode: '560094', prefer: 'pickup' },
  });
  expect(add.ok()).toBeTruthy();
  await page.goto('/bulk');
  await page.getByLabel(/^Qty PENCILS-HB/).fill('20');
  await page.getByLabel('Institution name').fill(school);
  await page.getByLabel('Contact person').fill('School Office');
  await page.getByRole('button', { name: 'Ask for a quote' }).click();
  await expect(page.getByTestId('my-bulk-detail')).toBeVisible();
  await expect(page.getByTestId('bulk-status')).toHaveText('Waiting for prices');
  const quoteUrl = page.url().split('?')[0]!;
  const quoteId = quoteUrl.split('/').pop()!;
  await logout(page);

  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await page.goto(`/admin/bulk/${quoteId}`);
  await page.getByLabel('Credit limit (₹)').fill('5000');
  await page.getByRole('button', { name: 'Save credit account' }).click();
  await expect(page.getByText('Credit account saved')).toBeVisible();
  await page.getByLabel(/^Your price PENCILS-HB/).fill('8');
  const store = page.locator('select[name=locationId] option', { hasText: 'GK-BLR-N' });
  await page.locator('select[name=locationId]').selectOption((await store.getAttribute('value'))!);
  await page.getByLabel('Allow paying on account').check();
  await page.getByRole('button', { name: 'Send the quote' }).click();
  await expect(page.getByTestId('bulk-status')).toHaveText('Quote ready');
  await logout(page);

  await customerLogin(page, phone, `/account/bulk/${quoteId}`);
  await expect(page.getByTestId('bulk-total')).toHaveText(/₹160/);
  await page.getByRole('button', { name: 'Accept and place the order' }).click();
  await expect(page.getByTestId('bulk-status')).toHaveText('Ordered');
  await page.reload();
  await expect(page.getByTestId('bulk-status')).toHaveText('Ordered');
  await expect(page.getByText(/Due ₹160/)).toBeVisible();
});

test('a parent saves an item, shares the list, buys it at the counter and reviews it', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const phone = freshPhone();
  const { north } = await ids();
  await customerLogin(page, phone, '/p/water-bottle');
  await page.getByTestId('wishlist-form').getByRole('button', { name: 'Save to wishlist' }).click();
  await expect(
    page.getByTestId('wishlist-form').getByRole('button', { name: 'Saved' }),
  ).toBeVisible();
  await expect(page.getByTestId('product-reviews')).toContainText(
    'You can review this once you have received it.',
  );
  await page.goto('/account/wishlist');
  const group = page.getByTestId('wishlist-group');
  await group.getByRole('button', { name: 'Share this list' }).click();
  const url = await page.getByTestId('share-buttons').getAttribute('data-share-url');
  const code = /\/w\/([a-z0-9]+)/.exec(url ?? '')?.[1];
  expect(code).toBeTruthy();
  await logout(page);
  await page.goto(`/w/${code}`);
  await expect(page.getByTestId('shared-wishlist')).toBeVisible();
  await expect(page.getByTestId('shared-wishlist')).not.toContainText(phone);

  // A counter sale to this phone is a delivered order: now they may review it.
  await staffLogin(page, 'staff.gk-blr-n@gurukulam.test', '/store');
  await page.goto(`/store/${north}/counter`);
  const scan = page.getByTestId('counter-scan');
  await scan.fill('BOTTLE');
  await scan.press('Enter');
  await expect(page.getByTestId('counter-line')).toHaveCount(1);
  await page.getByLabel('Cash received (₹)').fill('2000');
  await page.locator('#counter-phone').fill(phone);
  await page.getByTestId('counter-complete').click();
  await expect(page.getByTestId('counter-done')).toBeVisible();
  await logout(page);

  await customerLogin(page, phone, '/p/water-bottle');
  const headline = `Does not leak ${unique()}`;
  const reviews = page.getByTestId('product-reviews');
  const star4 = reviews.getByRole('radio', { name: '4 stars' });
  // The section streams in; the form starts open while a product has no reviews.
  await expect(reviews.getByText('Write a review')).toBeVisible();
  if (!(await reviews.locator('details[open]').count()))
    await reviews.getByText('Write a review').click();
  await star4.check({ force: true });
  await reviews.getByLabel('Headline').fill(headline);
  await reviews.getByLabel('Your review').fill('Survived a whole term in the school bag.');
  await reviews.getByRole('button', { name: 'Submit review' }).click();
  await expect(reviews.getByRole('button', { name: 'Delete your review' })).toBeVisible();
  await logout(page);

  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await page.goto('/admin/reviews');
  const row = page.getByTestId('review-row').filter({ hasText: headline });
  await row.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByTestId('review-row').filter({ hasText: headline })).toHaveCount(0);
  await page.goto('/p/water-bottle');
  await expect(page.getByTestId('review').filter({ hasText: headline })).toBeVisible();
  await expect(page.getByTestId('rating-average')).toBeVisible();
  const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
  expect(ld).toContain('AggregateRating');
});
