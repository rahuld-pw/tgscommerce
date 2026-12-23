import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { choosePincode, customerLogin, freshPhone, staffLogin } from './helpers';

test('shoppers open a school booklist and add the picked lines to the cart', async ({ page }) => {
  await page.goto('/');
  await choosePincode(page, '560094');
  await page.goto('/booklists');
  await page.locator('main a[href^="/booklists/"]').filter({ hasText: 'Class 1' }).first().click();
  await expect(page.getByTestId('booklist-lines')).toBeVisible();
  await expect(page.getByTestId('booklist-total')).toContainText('₹');
  await page.getByTestId('booklist-add').click();
  await expect(page.getByTestId('booklist-status')).toBeVisible();
  await page.goto('/cart');
  await expect(page.getByTestId('cart-line').first()).toBeVisible();
  await expect(page.locator('[data-sku="BOOK-MATHEMATICS-1"]')).toBeVisible();
});

test('customers see their points, invite link and family pages', async ({ page }) => {
  await customerLogin(page, freshPhone(), '/account/rewards');
  await expect(page.getByTestId('points-balance')).toHaveText('0');
  await expect(page.getByTestId('invite-link')).toHaveValue(/\/r\/[A-Z2-9]{7}$/);
  await page.goto('/account/children');
  const form = page.getByTestId('add-child');
  await form.getByLabel('Name', { exact: false }).first().fill('Asha');
  await form.getByRole('button').click();
  await expect(page.getByTestId('child-card')).toContainText('Asha');
});

test.describe('admin-only shop settings', () => {
  test.skip(({ isMobile }) => isMobile, 'shared shop settings: desktop only');

  test.afterAll(async () => {
    const h = createDb(process.env.DATABASE_URL!, { max: 1 });
    await h.db.execute(
      sql`update settings set value = 'true'::jsonb where key = 'pay_at_store_enabled'`,
    );
    await h.db.execute(sql`delete from settings where key = 'site_brand'`);
    await h.db.execute(
      sql`delete from settings where key in ('upi_vpa', 'upi_payee_name', 'cart_reminders')`,
    );
    await h.close();
  });

  test('admins switch pay at store off and on', async ({ page }) => {
    await staffLogin(page, 'admin@gurukulam.test', '/admin/settings');
    const box = page.locator('input[name="payAtStoreEnabled"]');
    await box.uncheck();
    await box.locator('xpath=ancestor::form').getByRole('button').last().click();
    await expect(page.getByText('Settings saved').first()).toBeVisible();
    await page.reload();
    await expect(page.locator('input[name="payAtStoreEnabled"]')).not.toBeChecked();
  });

  test('admins save the shop UPI id for the pickup desk QR', async ({ page }) => {
    await staffLogin(page, 'admin@gurukulam.test', '/admin/settings');
    const vpa = page.locator('input[name="upiVpa"]');
    const save = () => vpa.locator('xpath=ancestor::form').getByRole('button').last().click();
    await vpa.fill('not a upi id');
    await save();
    await expect(page.getByText('That is not a UPI id').first()).toBeVisible();
    await vpa.fill('gurukulam.e2e@okicici');
    await page.locator('input[name="upiPayeeName"]').fill('Gurukulam Store');
    await save();
    await expect(page.getByText('Settings saved').first()).toBeVisible();
    await page.reload();
    await expect(page.locator('input[name="upiVpa"]')).toHaveValue('gurukulam.e2e@okicici');
  });

  test('cart reminders: channels stay off until a provider is linked', async ({ page }) => {
    await staffLogin(page, 'admin@gurukulam.test', '/admin/settings');
    const card = page.getByTestId('cart-reminders');
    // E2E runs with fake providers only: nothing is linked.
    for (const c of ['email', 'whatsapp', 'sms', 'push']) {
      await expect(card.getByTestId(`not-linked-${c}`)).toBeVisible();
      await expect(card.locator(`input[name="channels"][value="${c}"]`)).toBeDisabled();
    }
    await expect(card.getByRole('link', { name: /Integrations/ }).first()).toHaveAttribute(
      'href',
      '/admin/integrations',
    );
    await card.locator('input[name="enabled"]').check();
    await card.getByRole('button').last().click();
    await expect(card.getByText('choose at least one channel')).toBeVisible();
  });

  test('SEO: robots, sitemap, structured data and the indexing switch', async ({
    page,
    request,
  }) => {
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Disallow: /admin');
    expect(robots).toMatch(/Sitemap: .*\/sitemap\.xml/);
    const map = await (await request.get('/sitemap.xml')).text();
    expect(map).toContain('/booklists/');
    expect(map).toContain('/p/');
    expect(map).not.toContain('/admin');

    await page.goto('/p/geometry-box');
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(JSON.parse(ld!)).toEqual(
      expect.arrayContaining([expect.objectContaining({ '@type': 'Product' })]),
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      /\/p\/geometry-box$/,
    );

    await staffLogin(page, 'catalog@gurukulam.test', '/admin/content');
    const card = page.getByTestId('seo-card');
    await card.locator('#f-description').fill('School books and kits, delivered.');
    await card.locator('input[name="googleVerification"]').fill('e2eToken_123');
    await card.locator('input[name="allowIndexing"]').uncheck();
    await card.getByRole('button', { name: 'Save SEO settings' }).click();
    await expect(card.getByTestId('form-status')).toContainText('SEO settings saved');

    await page.goto('/');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      'School books and kits, delivered.',
    );
    await expect(page.locator('meta[name="google-site-verification"]')).toHaveAttribute(
      'content',
      'e2eToken_123',
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    expect(await (await request.get('/robots.txt')).text()).toContain('Disallow: /');
  });

  test('admins upload a favicon', async ({ page, request }) => {
    const PNG = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    await staffLogin(page, 'catalog@gurukulam.test', '/admin/content');
    const card = page.getByTestId('brand-card');
    await card
      .locator('#f-favicon')
      .setInputFiles({ name: 'icon.png', mimeType: 'image/png', buffer: PNG });
    await card.getByRole('button', { name: 'Save name and logo' }).click();
    await expect(card.getByTestId('form-status')).toContainText('Shop name and logo saved');
    await page.goto('/');
    const href = await page.locator('link[rel="icon"]').first().getAttribute('href');
    expect(href).toMatch(/^\/brand\/icon\?v=[a-f0-9]{16}$/);
    const res = await request.get(href!);
    expect(res.headers()['content-type']).toBe('image/png');
  });
});

test('store staff see today’s pickup board', async ({ page }) => {
  await staffLogin(page, 'manager.gk-blr-n@gurukulam.test', '/store');
  const store = await page.locator('main a[href^="/store/"]').first().getAttribute('href');
  await page.goto(`${store!.match(/^\/store\/[^/?]+/)![0]}/today`);
  await expect(page.getByTestId('store-today')).toBeVisible();
});

test('admins open the school partner dashboard', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/partner');
  await expect(page.getByTestId('partner-dashboard')).toBeVisible();
});

test('REST: booklists for the app', async ({ request }) => {
  const list = await (await request.get('/api/v1/booklists')).json();
  expect(list.booklists.length).toBeGreaterThanOrEqual(2);
  const one = list.booklists.find((b: { grade: number }) => b.grade === 1);
  const res = await request.get(`/api/v1/booklists/${one.id}?pincode=560094`);
  const { booklist } = await res.json();
  expect(booklist.lines.length).toBeGreaterThan(0);
  expect(booklist.totalPaise).toBeGreaterThan(0);
  expect((await request.get('/api/v1/me/rewards')).status()).toBe(401);
});

test('REST: the app’s family, rewards, pre-order and payment-option calls', async ({ request }) => {
  const options = await (await request.get('/api/v1/checkout/payment-options')).json();
  expect(typeof options.payAtStore.enabled).toBe('boolean');
  expect(options.cod.maxPaise).toBeGreaterThan(0);

  const phone = freshPhone();
  await request.post('/api/v1/auth/otp/request', { data: { phone } });
  const s = await (
    await request.post('/api/v1/auth/otp/verify', {
      data: { phone, otp: process.env.FAKE_OTP_CODE ?? '123456' },
    })
  ).json();
  const headers = { Authorization: `Bearer ${s.token}` };

  const { schools } = await (await request.get('/api/v1/schools')).json();
  const made = await request.post('/api/v1/me/children', {
    headers,
    data: { name: 'Asha', schoolId: schools[0].id, grade: 1, section: 'B' },
  });
  expect(made.status()).toBe(201);
  const { child } = await made.json();
  const changed = await request.put(`/api/v1/me/children/${child.id}`, {
    headers,
    data: { name: 'Asha R', schoolId: schools[0].id, grade: 2, section: null },
  });
  expect((await changed.json()).child.grade).toBe(2);

  const rewards = (await (await request.get('/api/v1/me/rewards', { headers })).json()).rewards;
  expect(rewards.balance).toBe(0);
  expect(rewards.referralUrl).toContain(`/r/${rewards.referralCode}`);

  const { booklists } = await (await request.get('/api/v1/booklists')).json();
  const pre = await request.post(`/api/v1/booklists/${booklists[0].id}/preorder`, {
    headers,
    data: { studentId: child.id },
  });
  expect(pre.status()).toBe(201);
  const { preorders } = await (await request.get('/api/v1/me/preorders', { headers })).json();
  expect(preorders[0].studentName).toBe('Asha R');
  expect(
    (await request.delete(`/api/v1/me/preorders/${preorders[0].id}`, { headers })).status(),
  ).toBe(204);
  expect((await request.delete(`/api/v1/me/children/${child.id}`, { headers })).status()).toBe(204);
});
