import { expect, test } from '@playwright/test';
import { choosePincode } from './helpers';

test.describe('location', () => {
  test('pincode entry: unknown pincode errors, known pincode sets the chip', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('location-chip')).toContainText('Choose your location');
    await page.getByTestId('location-chip').click();
    await page.getByLabel('Pincode').fill('999999');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.getByTestId('location-error')).toContainText('do not deliver');
    await page.getByLabel('Pincode').fill('560094');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.getByTestId('location-chip')).toContainText('560094, Bengaluru');
  });

  test('"use my current location" resolves the device position to a pincode', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      geolocation: { latitude: 12.3367, longitude: 76.6168 },
      permissions: ['geolocation'],
    });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByTestId('location-chip').click();
    await page.getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByTestId('location-chip')).toContainText('570017, Mysuru');
    await ctx.close();
  });
});

test.describe('listing and search', () => {
  test('listings only show what reaches the pincode, with badges', async ({ page }) => {
    await page.goto('/');
    await choosePincode(page, '570017');
    await page.goto('/c/kits');
    await expect(
      page.getByTestId('product-card').filter({ hasText: 'Class 8 CBSE Kit' }),
    ).toBeVisible();
    await expect(page.getByTestId('availability-badge').first()).toBeVisible();

    await choosePincode(page, '600001');
    await page.goto('/c/kits');
    await expect(
      page.getByTestId('product-card').filter({ hasText: 'Class 8 CBSE Kit' }),
    ).toHaveCount(0);
  });

  test('search tolerates typos and filters work without JavaScript state', async ({ page }) => {
    await page.goto('/search?q=mathmatics');
    await expect(
      page.getByTestId('product-card').filter({ hasText: 'Mathematics Textbook' }).first(),
    ).toBeVisible();
    await page.goto('/c/stationery?sort=price_asc&maxPrice=50');
    const prices = await page.getByTestId('price').allTextContents();
    const values = prices.map((p) => Number(p.replace(/[^\d.]/g, '')));
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((v) => v <= 50)).toBe(true);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
  });
});

test.describe('product, kit and school pages', () => {
  test('variant picker switches SKU and shows fulfilment options', async ({ page }) => {
    await page.goto('/');
    await choosePincode(page, '560094');
    await page.goto('/p/uniform-shirt');
    await page.getByRole('button', { name: '28', exact: true }).click();
    await expect(page.getByText('Size: 28')).toBeVisible();
    await expect(
      page.getByTestId('fulfilment-options').or(page.getByTestId('unavailable')),
    ).toBeVisible();
  });

  test('kit: removing an optional item lowers the server-quoted price', async ({ page }) => {
    await page.goto('/kits/kit-blr-south-5');
    const before = Number(
      (await page.getByTestId('price').first().textContent())!.replace(/[^\d.]/g, ''),
    );
    await page.getByRole('checkbox').first().uncheck();
    await expect(page.getByTestId('kit-credit')).toBeVisible();
    const after = Number(
      (await page.getByTestId('price').first().textContent())!.replace(/[^\d.]/g, ''),
    );
    expect(after).toBeLessThan(before);
  });

  test('shop by school and class', async ({ page }) => {
    await page.goto('/schools');
    await page
      .getByRole('link', { name: /Bengaluru North/ })
      .first()
      .click();
    await page.getByRole('link', { name: 'Class 1', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Recommended kit' })).toBeVisible();
    await expect(
      page.getByTestId('product-card').filter({ hasText: 'Class 1 CBSE Kit' }),
    ).toBeVisible();
  });
});

test('REST API serves OpenAPI and catalogue JSON', async ({ request }) => {
  const doc = await (await request.get('/api/v1/openapi.json')).json();
  expect(doc.paths['/products']).toBeDefined();
  const list = await (await request.get('/api/v1/products?q=geometry&pincode=560094')).json();
  expect(list.items[0].slug).toBe('geometry-box');
  const bad = await request.get('/api/v1/products?page=0');
  expect(bad.status()).toBe(422);
});
