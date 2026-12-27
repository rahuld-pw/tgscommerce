import { expect, type Page, test } from '@playwright/test';
import { staffLogin, unique } from './helpers';

const status = (page: Page) => page.getByTestId('form-status');
/** IST wall-clock `YYYY-MM-DDTHH:mm` for a datetime-local input. */
const ist = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(0, 16);

test('offer campaign: tier builder → PDP offer price, label and countdown → deactivate', async ({
  page,
}) => {
  const id = unique();
  await staffLogin(page, 'catalog@gurukulam.test', '/admin/offers');
  await page.getByRole('link', { name: 'New offer campaign' }).click();
  await page.getByLabel('Name').fill(`E2E flash ${id}`);
  await page.getByLabel('Priority (higher wins ties)').fill('50');
  const now = Date.now();
  // Tier 1: live now for 5 hours at 30% (at, not over, the approval limit); tier 2: 10% afterwards, open-ended.
  await page.getByLabel('Starts (IST) 1').fill(ist(now - 60 * 60_000));
  await page.getByLabel('Ends (IST) 1').fill(ist(now + 5 * 60 * 60_000));
  await page.getByLabel('Value (% or ₹) 1').fill('30');
  await page.getByLabel('Label shown to customers 1').fill(`Flash 30% ${id}`);
  await page.getByLabel('Starts (IST) 2').fill(ist(now + 5 * 60 * 60_000));
  await page.getByLabel('Value (% or ₹) 2').fill('10');
  await page.getByLabel('Applies to').fill('sku: watercolours');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/admin\/offers\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('campaign-calendar')).toBeVisible();
  await expect(page.getByText('Live', { exact: true })).toBeVisible();

  // Overlapping tiers are refused with a message.
  await page.getByLabel('Starts (IST) 3').fill(ist(now));
  await page.getByLabel('Value (% or ₹) 3').fill('5');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(status(page)).toContainText('tiers are invalid');

  const shopper = await page.context().browser()!.newPage();
  try {
    await shopperSees(shopper, id);
  } finally {
    // Deactivate even when an assertion failed, so reruns are not skewed by a leftover offer.
    await page.getByRole('button', { name: 'Deactivate' }).click();
    await expect(page.getByRole('button', { name: 'Activate' })).toBeVisible();
  }
  await shopper.goto('/p/watercolours');
  await expect(shopper.getByTestId('offer-label').filter({ hasText: id })).toHaveCount(0);
  await shopper.close();
});

async function shopperSees(shopper: Page, id: string) {
  await shopper.goto('/p/watercolours');
  await expect(shopper.getByTestId('price').first()).toHaveText('₹77');
  await expect(shopper.getByTestId('price-strike').first()).toContainText('₹120');
  await expect(shopper.getByTestId('offer-label').first()).toHaveText(`Flash 30% ${id}`);
  await expect(shopper.getByTestId('offer-countdown').first()).toContainText(
    /Ends in 4h|Ends in 5h/,
  );
  await shopper.goto('/search?q=watercolours');
  await expect(
    shopper
      .getByTestId('product-card')
      .filter({ hasText: 'Water Colour Cakes' })
      .getByTestId('price'),
  ).toHaveText('₹77');
}

test('coupon CRUD and server-side coupon check', async ({ page, request }) => {
  const code = `E2E${unique()}`.toUpperCase().slice(0, 20);
  await staffLogin(page, 'catalog@gurukulam.test', '/admin/coupons');
  await page.getByRole('link', { name: 'New coupon' }).click();
  await page.getByLabel('Code', { exact: true }).fill(code);
  await page.getByLabel('Type').selectOption('flat');
  await page.getByLabel('Value (% or ₹)').fill('20');
  await page.getByLabel('Minimum order (₹, after offers)').fill('200');
  await page.getByLabel('Applies to').fill('category: stationery');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/admin\/coupons\/[0-9a-f-]{36}$/);
  await page.goto('/admin/coupons');
  await expect(page.getByTestId('coupon-table')).toContainText(code);

  const product = await (await request.get('/api/v1/products/watercolours')).json();
  const skuId = product.product.skus[0].id as string;
  const quote = async (quantity: number, couponCode: string) =>
    (
      await (
        await request.post('/api/v1/pricing/quote', {
          data: { lines: [{ skuId, quantity }], couponCode },
        })
      ).json()
    ).quote;

  const small = await quote(1, code.toLowerCase());
  expect(small.coupon).toBeNull();
  expect(small.couponProblem.code).toBe('min_order');
  expect(small.couponProblem.message).toBe('Minimum order ₹200');

  const big = await quote(5, code);
  expect(big.coupon).toMatchObject({ code, discountPaise: 2000 });
  expect(big.totals.totalPaise).toBe(
    big.totals.subtotalPaise - big.totals.offerDiscountPaise - 2000,
  );
  expect(big.totals.taxablePaise + big.totals.cgstPaise + big.totals.sgstPaise).toBe(
    big.totals.totalPaise,
  );

  const signedOut = await quote(10, 'WELCOME50');
  expect(signedOut.couponProblem).toMatchObject({
    code: 'login_required',
    message: 'Log in to use this coupon',
  });
  expect((await quote(1, 'NOPE-NOPE')).couponProblem.message).toBe('Invalid coupon code');

  // Clients cannot send prices: unknown fields are ignored, the server price stands.
  const tampered = await (
    await request.post('/api/v1/pricing/quote', {
      data: { lines: [{ skuId, quantity: 1, unitPricePaise: 1 }] },
    })
  ).json();
  expect(tampered.quote.lines[0].unitPricePaise).toBe(11_000);
});

test('delivery fee rules are editable', async ({ page }) => {
  await staffLogin(page, 'catalog@gurukulam.test', '/admin/shipping-fees');
  await expect(page.getByTestId('fee-rule')).not.toHaveCount(0);
  const courier = page.getByTestId('fee-rule').filter({
    has: page.locator('select[name="mode"] option[value="courier"]:checked'),
  });
  await expect(courier.first().getByLabel('Fee (₹)')).toHaveValue('60');
  await courier.first().getByRole('button', { name: 'Save' }).click();
  await expect(courier.first().getByTestId('form-status')).toContainText('Saved');
});
