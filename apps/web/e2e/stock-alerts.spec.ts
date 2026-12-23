import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { choosePincode, customerLogin, freshPhone } from './helpers';

/**
 * "Notify me when it's back" (D-168): a shopper waits for a sold-out size; when stock comes in,
 * the `stock-alerts` job queues one message and the account page shows it. The uniform belt is
 * used by no other spec. Desktop only, since it changes shop-wide stock.
 */
const rootEnv = new URL('../../../.env', import.meta.url).pathname;
if (!process.env.CRON_SECRET && existsSync(rootEnv)) process.loadEnvFile(rootEnv);

/** Move BELT-M stock through ledger rows, so levels still rebuild from the ledger. */
async function setBelt(qty: Record<string, number>) {
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  await h.db.execute(sql`
    with want as (
      select s.id as sku_id, l.id as location_id,
             coalesce((${JSON.stringify(qty)}::jsonb ->> l.code)::int, 0)
               + il.reserved - il.on_hand as delta
        from inventory_levels il join skus s on s.id = il.sku_id
        join locations l on l.id = il.location_id
       where s.sku_code = 'BELT-M'
    ), moved as (
      insert into inventory_movements
        (sku_id, location_id, type, qty_on_hand_delta, qty_reserved_delta, ref_type, reason, actor_type)
      select sku_id, location_id, 'adjustment', delta, 0, 'adjustment', 'e2e stock alerts', 'system'
        from want where delta <> 0
      returning sku_id, location_id, qty_on_hand_delta
    )
    update inventory_levels il set on_hand = il.on_hand + m.qty_on_hand_delta, updated_at = now()
      from moved m where il.sku_id = m.sku_id and il.location_id = m.location_id`);
  await h.close();
}

test.describe('back-in-stock alerts', () => {
  test.skip(({ isMobile }) => isMobile, 'changes shop-wide stock: desktop only');
  let before: Record<string, number> = {};
  test.beforeAll(async ({ browserName: _b }, info) => {
    if (info.project.name !== 'desktop') return;
    const h = createDb(process.env.DATABASE_URL!, { max: 1 });
    const rows = (await h.db.execute(sql`
      select l.code, il.on_hand from inventory_levels il
        join skus s on s.id = il.sku_id join locations l on l.id = il.location_id
       where s.sku_code = 'BELT-M'`)) as unknown as { code: string; on_hand: number }[];
    await h.close();
    before = Object.fromEntries(rows.map((r) => [r.code, Number(r.on_hand)]));
  });
  test.afterAll(async ({ browserName: _b }, info) => {
    if (info.project.name === 'desktop') await setBelt(before);
  });

  test('wait for a sold-out size and hear when it is back', async ({ page, request }) => {
    test.setTimeout(150_000);
    await setBelt({});
    await customerLogin(page, freshPhone(), '/account');
    await expect(page).toHaveURL(/\/account$/);
    await choosePincode(page, '560094');
    const notify = page
      .getByTestId('stock-alert')
      .getByRole('button', { name: 'Notify me when it’s back' });
    // Stock is changed with SQL here, so another spec's cached availability (60 s) may still
    // say "in stock" for a while: reload until it has expired.
    await expect(async () => {
      await page.goto('/p/uniform-belt?sku=BELT-M');
      await expect(notify).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 75_000 });
    await notify.click();
    await expect(page.getByTestId('stock-alert')).toContainText('We’ll tell you when it’s back');
    await page.reload();
    await expect(page.getByTestId('stock-alert')).toContainText('We’ll tell you when it’s back');

    await page.goto('/account');
    const rows = page.getByTestId('stock-alerts');
    await expect(rows).toContainText('School Belt · Medium');
    await expect(rows).toContainText('Waiting');

    await setBelt({ 'GK-BLR-N': 5 });
    const res = await request.post('/api/v1/cron/stock-alerts', {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
    });
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { result: { notified: number } };
    expect(body.result.notified).toBeGreaterThanOrEqual(1);

    await page.reload();
    await expect(rows).toContainText('Back in stock');
  });
});
