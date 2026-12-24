import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { staffLogin } from './helpers';

test.describe.configure({ mode: 'serial' });

/** Set free stock at a store and record `sold` sales in the last weeks, all through the ledger. */
async function prepare() {
  const h = createDb(process.env.DATABASE_URL!, { max: 1 });
  try {
    await h.db.execute(sql`
      with target(code, want, sold) as (values ('GK-BLR-N', 2, 28), ('GK-BLR-S', 40, 0)),
      cur as (
        select s.id as sku_id, l.id as location_id, t.want, t.sold,
               coalesce(il.on_hand, 0) as on_hand, coalesce(il.reserved, 0) as reserved
          from target t join locations l on l.code = t.code
          join skus s on s.sku_code = 'WATERCOLOURS'
          left join inventory_levels il on il.sku_id = s.id and il.location_id = l.id),
      ins as (
        insert into inventory_levels (sku_id, location_id, on_hand, reserved)
        select sku_id, location_id, 0, 0 from cur on conflict do nothing returning sku_id),
      moved as (
        insert into inventory_movements
          (sku_id, location_id, type, qty_on_hand_delta, qty_reserved_delta, ref_type, reason, actor_type)
        select sku_id, location_id, 'adjustment'::movement_type, want + sold - (on_hand - reserved), 0,
               'adjustment', 'e2e balance', 'system'::actor_type
          from cur where want + sold - (on_hand - reserved) <> 0
        union all
        select sku_id, location_id, 'sale'::movement_type, -sold, 0, 'adjustment', 'e2e balance sale',
               'system'::actor_type
          from cur where sold > 0
        returning sku_id, location_id, qty_on_hand_delta)
      update inventory_levels il set on_hand = il.on_hand + d.delta
        from (select sku_id, location_id, sum(qty_on_hand_delta) as delta from moved
               group by sku_id, location_id) d
       where il.sku_id = d.sku_id and il.location_id = d.location_id`);
  } finally {
    await h.close();
  }
}

test('admins move spare stock to the store that sells it', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes shared stock');
  await prepare();
  await staffLogin(page, 'admin@gurukulam.test', '/admin');
  await page.goto('/admin/transfers/balance');
  await expect(page.getByRole('heading', { name: 'Stock balancing' })).toBeVisible();
  const move = page.getByTestId('balance-move').filter({ hasText: 'WATERCOLOURS' }).first();
  await expect(move).toContainText('→');
  const line = move.getByTestId('balance-line').filter({ hasText: 'WATERCOLOURS' });
  // 1 a day at North (more on reruns, which add sales), none at South: well over 10.
  const suggested = Number(await line.getByRole('spinbutton').inputValue());
  expect(suggested).toBeGreaterThan(10);
  await line.getByRole('spinbutton').fill('10');
  await move.getByRole('button', { name: 'Create transfer' }).click();
  await expect(move.getByRole('status')).toContainText(/Transfer TR-\d+ created/);
  const no = /TR-\d+/.exec(await move.getByRole('status').innerText())![0];

  // The rest stays suggested, and the transfer exists; cancel it so reruns start clean.
  await page.reload();
  await expect(
    page.getByTestId('balance-line').filter({ hasText: 'WATERCOLOURS' }).getByRole('spinbutton'),
  ).toHaveValue(String(suggested - 10));
  await page.goto('/admin/transfers');
  await page.getByRole('link', { name: no }).click();
  await page.getByLabel('Reason').fill('e2e cleanup');
  await page.getByRole('button', { name: 'Cancel transfer' }).click();
  await expect(page.getByText('Cancelled: e2e cleanup')).toBeVisible();
});
