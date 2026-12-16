import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { customerLogin, freshPhone, staffLogin } from './helpers';

/** Phase 9: reports and CSV, the audit log, the notification outbox/templates, preferences. */

const rootEnv = new URL('../../../.env', import.meta.url).pathname;
if (!process.env.CRON_SECRET && existsSync(rootEnv)) process.loadEnvFile(rootEnv);

test('admin dashboard, reports and CSV export', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await expect(page.getByTestId('dashboard-tiles')).toContainText('Orders today');

  await page.goto('/admin/reports?kind=sales&group=category');
  await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sales', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const csv = await page.request.get('/admin/reports/csv?kind=sales&group=day');
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-type']).toContain('text/csv');
  expect(csv.headers()['content-disposition']).toMatch(/gurukulam-sales-day-.*\.csv/);
  expect((await csv.text()).split(/\r?\n/)[0]).toBe(
    'Group,Orders,Units,MRP value (Rs),Offer discount (Rs),Coupon discount (Rs),Shipping (Rs),GST (Rs),Net sales (Rs),Order value (Rs)',
  );

  await page.getByRole('link', { name: 'Stock valuation' }).click();
  await expect(page.getByTestId('report-table')).toContainText('Value at cost');
  await page.getByRole('link', { name: 'Fulfilment SLA' }).click();
  await expect(page).toHaveURL(/kind=sla/);

  // A backwards range is explained, not an error page.
  await page.goto('/admin/reports?kind=sales&from=2027-02-01&to=2027-01-01');
  await expect(page.getByRole('alert').filter({ hasText: 'must not be after' })).toBeVisible();
});

test('reports are admin-only', async ({ page }) => {
  await staffLogin(page, 'staff.gk-blr-n@gurukulam.test', '/store');
  const res = await page.request.get('/admin/reports/csv?kind=stock');
  expect(res.status()).toBe(403);
});

test('template edits are validated and show in the audit log', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/admin/notifications/templates');
  const section = page.getByTestId('template-refund.processed');
  const sms = section.locator('form').first();
  const body = sms.getByLabel('Message');
  const original = await body.inputValue();
  await body.fill('Refund {{amount}} {{bogus}}');
  await sms.getByRole('button', { name: 'Save' }).click();
  await expect(sms).toContainText('unknown variables: bogus');
  await body.fill(original);
  await sms.getByRole('button', { name: 'Save' }).click();
  await expect(sms).toContainText('Template saved');

  await page.goto('/admin/audit?action=notification_template.');
  await expect(page.getByTestId('audit-rows')).toContainText('notification_template.update');
  await page.getByTestId('audit-rows').getByText('Changes').first().click();
  await expect(page.getByTestId('audit-rows')).toContainText('"body"');
});

test('the outbox delivers queued messages and lists them', async ({ page, request }) => {
  const res = await request.post('/api/v1/cron/notifications-send', {
    headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
  });
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { ok: boolean; result: { claimed: number } };
  expect(body.ok).toBe(true);
  expect(typeof body.result.claimed).toBe('number');

  await staffLogin(page, 'admin@gurukulam.test', '/admin/notifications');
  await page.goto('/admin/notifications?status=sent');
  await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
  await expect(page.getByText(/Last 7 days: \d+ sent/)).toBeVisible();
});

test('customers choose their notification channels on the web and over REST', async ({ page }) => {
  const phone = freshPhone();
  await customerLogin(page, phone, '/account');
  await expect(page).toHaveURL(/\/account$/);
  const card = page.getByTestId('preferences');
  await card.getByLabel('Order updates on WhatsApp').check();
  await card.getByRole('button', { name: 'Save choices' }).click();
  await expect(card).toContainText('Your choices are saved.');
  await page.reload();
  await expect(
    page.getByTestId('preferences').getByLabel('Order updates on WhatsApp'),
  ).toBeChecked();

  // Same session over REST (the app sends a bearer token; the cookie works the same way).
  const request = page.request;
  const headers = {};
  const got = await (await request.get('/api/v1/me/preferences', { headers })).json();
  expect(got.preferences).toMatchObject({ sms: true, whatsapp: true, marketing: false });
  const patched = await request.patch('/api/v1/me/preferences', {
    headers,
    data: { marketing: true, whatsapp: false },
  });
  expect(patched.status()).toBe(200);
  expect((await patched.json()).preferences).toMatchObject({ whatsapp: false, marketing: true });
  expect(
    (await request.patch('/api/v1/me/preferences', { headers, data: { sms: false } })).status(),
  ).toBe(422);
});
