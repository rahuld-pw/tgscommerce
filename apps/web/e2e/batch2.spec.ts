import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { choosePincode, PASSWORD, staffLogin, unique } from './helpers';

const CODE = process.env.FAKE_OTP_CODE ?? '123456';

test('the location chip shows the city and pincode; pickup lists only what a store has', async ({
  page,
}) => {
  await page.goto('/');
  await choosePincode(page, '560094');
  const chip = page.getByTestId('location-chip');
  // Bengaluru has pickup stores, so store pickup comes first until the shopper chooses (D-125).
  await expect(chip).toContainText('Collect in');
  await expect(chip).toContainText('Bengaluru 560094');

  await chip.click();
  await expect(page.getByTestId('location-selected')).toContainText('Bengaluru, Karnataka');
  await page.getByTestId('mode-delivery').click();
  await expect(chip).toContainText('Deliver to');
  await page.getByTestId('mode-pickup').click();
  await expect(page.getByTestId('pickup-stores')).toBeVisible();
  await expect(chip).toContainText('Collect in');
  await page.keyboard.press('Escape');

  // Listings now filter to items a Bengaluru store has, and quick add picks pickup.
  await page.goto('/c/writing');
  await expect(page.getByRole('link', { name: 'Remove filter: Store pickup' })).toBeVisible();
  const eraser = page.getByTestId('product-card').filter({ hasText: 'Dust-free Eraser' });
  await eraser.getByRole('button', { name: /Add Dust-free Eraser .* to cart/ }).click();
  await expect(page.getByTestId('cart-drawer')).toBeVisible();
  await page.goto('/cart');
  await expect(page.getByTestId('pickup-address').first()).toContainText('Bengaluru');

  // Back to delivery: the filter goes away.
  await chip.click();
  await page.getByTestId('mode-delivery').click();
  await expect(chip).toContainText('Deliver to');
});

test('admins add a location, with a generated code', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'adds a shop-wide location');
  const name = `E2E Depot ${unique()}`;
  await staffLogin(page, 'admin@gurukulam.test', '/admin/locations');
  await page.getByLabel('Type').selectOption('central_warehouse');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Address').fill('1 Depot Road');
  await page.getByLabel('City', { exact: true }).fill('Testpur');
  await page.getByLabel('State').fill('Tripura');
  await page.locator('#f-pincode').fill('799998');
  await page.getByRole('button', { name: 'Add location' }).click();
  await expect(page).toHaveURL(/\/admin\/locations\/[0-9a-f-]+\?created=1$/);
  await expect(page.getByRole('status')).toContainText('Location added');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('GK-TES-E');
  // Remove it again at once: other specs count the stores.
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  await h.db.execute(sql`delete from locations where name = ${name}`);
  await h.close();
});

test('slugs fill in from the name', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/admin/categories');
  const form = page.locator('form').filter({ has: page.locator('#f-slug') });
  await form.getByLabel('Name', { exact: true }).fill('Art & Craft Kits');
  await expect(form.locator('#f-slug')).toHaveValue('art-and-craft-kits');
  await form.locator('#f-slug').fill('my-own');
  await form.getByLabel('Name', { exact: true }).fill('Something else');
  await expect(form.locator('#f-slug')).toHaveValue('my-own');
});

test('admins remove an account', async ({ page }) => {
  const email = `e2e.remove.${unique()}@example.com`;
  await staffLogin(page, 'admin@gurukulam.test', '/admin/users');
  await page.getByLabel('Full name').fill('To Remove');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password (12+ characters)').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/created=1$/);
  const card = page.getByTestId('remove-user');
  await card.getByRole('checkbox').check();
  await card.getByRole('button', { name: 'Remove account' }).click();
  await expect(page).toHaveURL(/\/admin\/users\?removed=deleted$/);
  await expect(page.getByRole('status')).toContainText('Account deleted');
});

test('REST: app sign-up with an emailed code', async ({ request }) => {
  const email = `e2e.appsignup.${unique()}@example.com`;
  const sent = await request.post('/api/v1/auth/email-otp/request', { data: { email } });
  expect(sent.status()).toBe(200);
  const bad = await request.post('/api/v1/auth/signup', {
    data: { email, otp: CODE, fullName: 'App User', acceptTerms: false },
  });
  expect(bad.status()).toBe(422);
  const r = await request.post('/api/v1/auth/signup', {
    data: {
      email,
      otp: CODE,
      fullName: 'App User',
      studentName: 'Kid',
      grade: 3,
      acceptTerms: true,
    },
  });
  expect(r.status()).toBe(200);
  const body = await r.json();
  expect(body.token).toBeTruthy();
  const me = await request.get('/api/v1/me', {
    headers: { authorization: `Bearer ${body.token}` },
  });
  expect((await me.json()).user.fullName).toBe('App User');
});

test('REST: pickup stores for a pincode, and quick add that prefers pickup', async ({
  request,
}) => {
  const near = await request.get('/api/v1/location/pickup-stores?pincode=560094');
  expect(near.ok()).toBe(true);
  const { stores } = (await near.json()) as {
    stores: { locationId: string; addressLine: string; city: string }[];
  };
  expect(stores.length).toBeGreaterThan(0);
  expect(stores[0]!.city).toBe('Bengaluru');
  expect(stores[0]!.addressLine).not.toBe('');
  const none = await request.get('/api/v1/location/pickup-stores?pincode=400001');
  expect(((await none.json()) as { stores: unknown[] }).stores).toEqual([]);

  const list = await request.get(
    '/api/v1/products?pincode=560094&mode=pickup&category=writing&pageSize=24',
  );
  const { items } = (await list.json()) as { items: { quickAddSkuId: string | null }[] };
  const skuId = items.find((p) => p.quickAddSkuId)?.quickAddSkuId;
  expect(skuId).toBeTruthy();
  const quick = await request.post('/api/v1/cart/quick', {
    data: { skuId, pincode: '560094', prefer: 'pickup' },
  });
  expect(quick.ok()).toBe(true);
  const { cartToken } = (await quick.json()) as { cartToken: string };
  const cart = await request.get('/api/v1/cart?pincode=560094', {
    headers: { 'x-cart-token': cartToken },
  });
  const { cart: body } = (await cart.json()) as {
    cart: {
      lines: { fulfilment: string; pickupLocationId: string | null }[];
      pickupStores: { locationId: string }[];
    };
  };
  expect(body.lines[0]).toMatchObject({ fulfilment: 'pickup' });
  expect(body.pickupStores.map((s) => s.locationId)).toContain(body.lines[0]!.pickupLocationId);
});
