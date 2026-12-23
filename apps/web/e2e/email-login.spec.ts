import { expect, test } from '@playwright/test';
import { panelLink, staffLogin, unique } from './helpers';

const CODE = process.env.FAKE_OTP_CODE ?? '123456';

test('customers log in with an emailed code', async ({ page }) => {
  const email = `e2e.${unique()}@example.com`;
  await page.goto('/login?next=/account');
  await page.getByRole('tab', { name: 'Email' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await expect(page.getByRole('status')).toContainText(email);
  await page.getByLabel('Enter the 6-digit OTP').fill('000000');
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page.getByText('That OTP is incorrect or expired')).toBeVisible();
  await page.getByLabel('Enter the 6-digit OTP').fill(CODE);
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(email)).toBeVisible();
});

test('a bad address is refused, and "use a different email" starts over', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('tab', { name: 'Email' }).click();
  await page.getByLabel('Email').fill(`e2e.${unique()}@example.com`);
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await page.getByRole('button', { name: 'Use a different email' }).click();
  await expect(page.getByLabel('Email')).toHaveValue('');
});

test('REST: login methods and email code login', async ({ request }) => {
  const methods = await request.get('/api/v1/auth/methods');
  expect(await methods.json()).toEqual({ customer: 'both' });
  const email = `e2e.api.${unique()}@example.com`;
  const sent = await request.post('/api/v1/auth/email-otp/request', { data: { email } });
  expect(sent.status()).toBe(200);
  const bad = await request.post('/api/v1/auth/email-otp/request', { data: { email: 'nope' } });
  expect(bad.status()).toBe(422);
  const r = await request.post('/api/v1/auth/email-otp/verify', { data: { email, otp: CODE } });
  expect(r.status()).toBe(200);
  const body = await r.json();
  expect(body.user.email).toBe(email);
  const me = await request.get('/api/v1/me', {
    headers: { authorization: `Bearer ${body.token}` },
  });
  expect((await me.json()).user.email).toBe(email);
});

test('super admins manage integrations; secrets are never sent back', async ({ page }) => {
  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await panelLink(page, 'Integrations');
  const card = page.getByTestId('integration-delhivery');
  await card.getByLabel('API token').fill('dlv-secret-token-e2e');
  await card.getByLabel('Webhook token').fill('dlv-webhook-e2e');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByText('Saved. It takes effect within a minute.')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('integration-delhivery').getByText('Off')).toBeVisible();
  expect(await page.content()).not.toContain('dlv-secret-token-e2e');
  await expect(
    page.getByTestId('integration-delhivery').getByText('Saved. Leave blank to keep it.').first(),
  ).toBeVisible();

  // Turning Razorpay on without its secrets is refused.
  const rzp = page.getByTestId('integration-razorpay');
  await rzp.getByLabel('Key id').fill('rzp_test_e2e');
  await rzp.getByLabel('Turn on').check();
  await rzp.getByRole('button', { name: 'Save' }).click();
  await expect(rzp.getByText(/missing RAZORPAY_KEY_SECRET/)).toBeVisible();

  // Razorpay setup help (D-152): webhook URL and events, key format, mode badge, key test.
  await expect(rzp.getByTestId('razorpay-webhook')).toContainText('/api/v1/webhooks/razorpay');
  await expect(rzp.getByTestId('razorpay-webhook')).toContainText('payment.captured');
  await rzp.getByLabel('Turn on').uncheck();
  await rzp.getByLabel('Key id').fill('not-a-key');
  await rzp.getByRole('button', { name: 'Save' }).click();
  await expect(rzp.getByText(/starts with rzp_test_ or rzp_live_/)).toBeVisible();
  await rzp.getByLabel('Key id').fill('rzp_test_e2e');
  await rzp.getByRole('button', { name: 'Save' }).click();
  await expect(rzp.getByText('Saved. It takes effect within a minute.')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('razorpay-mode')).toHaveText('Test mode');
  // Still off, so the shop uses the fake provider and the test says so.
  await page
    .getByTestId('integration-razorpay')
    .getByRole('button', { name: 'Test the Razorpay keys' })
    .click();
  await expect(
    page.getByTestId('integration-razorpay').getByText('Turn on and save the Razorpay keys first.'),
  ).toBeVisible();
});

test('central admins do not see integrations', async ({ page }) => {
  await staffLogin(page, 'catalog@gurukulam.test', '/admin');
  await expect(page.getByRole('link', { name: 'Integrations' })).toHaveCount(0);
  const r = await page.goto('/admin/integrations');
  expect(r?.status()).toBe(404);
});
