import { expect, test, type APIRequestContext } from '@playwright/test';
import { freshPhone, PASSWORD } from './helpers';

/** The REST endpoints the mobile app's store and agent modes use (bearer auth, no cookie). */

async function bearer(request: APIRequestContext, email: string) {
  const res = await request.post('/api/v1/auth/password', { data: { email, password: PASSWORD } });
  expect(res.status()).toBe(200);
  const { token } = (await res.json()) as { token: string };
  return { Authorization: `Bearer ${token}` };
}

test('store mode: locations, queue, stock lookup and a cycle count', async ({ request }) => {
  const headers = await bearer(request, 'staff.gk-blr-n@gurukulam.test');
  const locs = await (await request.get('/api/v1/staff/locations', { headers })).json();
  const loc = locs.locations.find((l: { code: string }) => l.code === 'GK-BLR-N');
  expect(loc).toBeTruthy();

  const queue = await request.get(`/api/v1/staff/locations/${loc.id}/shipments?status=all`, {
    headers,
  });
  expect(queue.status()).toBe(200);
  expect(Array.isArray((await queue.json()).shipments)).toBe(true);

  const stock = await (
    await request.get(`/api/v1/staff/locations/${loc.id}/stock?q=SHIRT`, { headers })
  ).json();
  expect(stock.rows.length).toBeGreaterThan(0);
  expect(stock.rows[0]).toHaveProperty('available');

  const started = await request.post(`/api/v1/staff/locations/${loc.id}/counts`, {
    headers,
    data: { note: 'mobile e2e' },
  });
  expect(started.status()).toBe(200);
  const { countId } = await started.json();
  const detail = await (await request.get(`/api/v1/staff/counts/${countId}`, { headers })).json();
  expect(detail.count.status).toBe('draft');
  const line = detail.items[0];
  const saved = await (
    await request.put(`/api/v1/staff/counts/${countId}/lines`, {
      headers,
      data: { lines: [{ itemId: line.id, countedQty: line.systemQty }] },
    })
  ).json();
  expect(saved.items.find((i: { id: string }) => i.id === line.id).variance).toBe(0);
  const submitted = await (
    await request.post(`/api/v1/staff/counts/${countId}/submit`, { headers })
  ).json();
  expect(submitted.count.status).toBe('submitted');
});

test('pickup verify: unknown numbers; staff of another store are refused', async ({ request }) => {
  const headers = await bearer(request, 'staff.gk-blr-n@gurukulam.test');
  const { locations } = await (await request.get('/api/v1/staff/locations', { headers })).json();
  const loc = locations[0];
  // An unknown number is a 404 (no attempt to count); a wrong code for a real one is a 200 miss
  // (covered with a real order in fulfilment.spec.ts through the same service).
  const unknown = await request.post(`/api/v1/staff/locations/${loc.id}/pickup/verify`, {
    headers,
    data: { code: '000000', ref: 'GK-000000-00000-1' },
  });
  expect(unknown.status()).toBe(404);
  expect((await unknown.json()).error.code).toBe('not_ready');

  const agent = await bearer(request, 'agent.gk-blr-n@gurukulam.test');
  const drops = await request.get('/api/v1/agent/drops', { headers: agent });
  expect(drops.status()).toBe(200);
  expect(Array.isArray((await drops.json()).drops)).toBe(true);
  const refused = await request.get(`/api/v1/staff/locations/${loc.id}/stock`, { headers: agent });
  expect(refused.status()).toBe(403);
});

test('customer: push token register and web handoff', async ({ request, browser }) => {
  const phone = freshPhone();
  await request.post('/api/v1/auth/otp/request', { data: { phone } });
  const s = await (
    await request.post('/api/v1/auth/otp/verify', {
      data: { phone, otp: process.env.FAKE_OTP_CODE ?? '123456' },
    })
  ).json();
  const headers = { Authorization: `Bearer ${s.token}` };

  const token = `ExponentPushToken[e2e${Date.now().toString(36)}abcdef]`;
  expect(
    (
      await request.post('/api/v1/devices', { headers, data: { token, platform: 'android' } })
    ).status(),
  ).toBe(204);
  expect((await request.delete('/api/v1/devices', { headers, data: { token } })).status()).toBe(
    204,
  );

  expect(
    (await request.post('/api/v1/auth/handoff', { headers, data: { next: '/admin' } })).status(),
  ).toBe(403);
  const h = await (
    await request.post('/api/v1/auth/handoff', {
      headers,
      data: { next: '/orders/GK-000000-00000' },
    })
  ).json();

  // A fresh browser (no cookies) signs in through the link exactly once.
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(new URL(h.url).pathname + new URL(h.url).search);
  expect(new URL(page.url()).pathname).toBe('/orders/GK-000000-00000');
  const me = await page.request.get('/api/v1/me');
  expect((await me.json()).user.phone).toContain(phone);
  const again = await ctx.newPage();
  await again.context().clearCookies();
  await again.goto(new URL(h.url).pathname + new URL(h.url).search);
  expect(new URL(again.url()).pathname).toBe('/login');
  await ctx.close();
});
