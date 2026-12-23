import { expect, test } from '@playwright/test';
import { createDb, sql } from '@gk/db';
import { choosePincode, customerLogin, freshPhone, staffLogin } from './helpers';

/**
 * Back-orders (D-160): a sold-out SKU with a restock lead time can still be ordered and paid
 * online; it waits for stock as its own shipment and shows on the store's reorder page. Crayons
 * are used by no other spec. Desktop only, since it changes shop-wide stock.
 */
test.describe('back-orders', () => {
  test.skip(({ isMobile }) => isMobile, 'changes shop-wide stock: desktop only');

  // Hooks run per project even when its tests are skipped: only the desktop run touches stock.
  test.beforeAll(async ({ browserName: _b }, info) => {
    if (info.project.name !== 'desktop') return;
    const h = createDb(process.env.DATABASE_URL!, { max: 1 });
    await h.db.execute(sql`update skus set backorder_days = 7 where sku_code = 'CRAYONS-24'`);
    // Sell out everywhere through ledger rows, so levels still rebuild from the ledger.
    await h.db.execute(sql`
      with want as (
        select il.sku_id, il.location_id, il.on_hand - il.reserved as free
          from inventory_levels il join skus s on s.id = il.sku_id
         where s.sku_code = 'CRAYONS-24' and il.on_hand - il.reserved > 0
      ), moved as (
        insert into inventory_movements
          (sku_id, location_id, type, qty_on_hand_delta, qty_reserved_delta, ref_type, reason, actor_type)
        select sku_id, location_id, 'adjustment', -free, 0, 'adjustment', 'e2e sell-out', 'system'
          from want
        returning sku_id, location_id, qty_on_hand_delta
      )
      update inventory_levels il set on_hand = il.on_hand + m.qty_on_hand_delta, updated_at = now()
        from moved m where il.sku_id = m.sku_id and il.location_id = m.location_id`);
    await h.close();
  });
  test.afterAll(async ({ browserName: _b }, info) => {
    if (info.project.name !== 'desktop') return;
    const h = createDb(process.env.DATABASE_URL!, { max: 1 });
    await h.db.execute(sql`update skus set backorder_days = null where sku_code = 'CRAYONS-24'`);
    await h.close();
  });

  test('order a sold-out item, pay once, and it waits for stock', async ({ page }) => {
    await customerLogin(page, freshPhone(), '/');
    await choosePincode(page, '560094');
    await page.goto('/p/crayons-24');
    await expect(page.getByTestId('backorder-note')).toContainText('about 7 days');
    const add = page.getByTestId('add-to-cart');
    await add.getByLabel(/Pickup at Gurukulam School, Bengaluru North/).check();
    await add.getByRole('button', { name: 'Add to cart' }).click();
    await expect(page.getByTestId('cart-status')).toContainText('Added to cart');

    await page.goto('/checkout');
    await expect(page.getByTestId('shipment-backorder').first()).toBeVisible();
    // Back-orders are paid online only.
    await expect(page.getByLabel(/Pay at the store/)).toHaveCount(0);
    await page.getByTestId('place-order').click();
    await expect(page).toHaveURL(/\/checkout\/pay\//);
    await page.getByTestId('fake-pay').click();
    await expect(page).toHaveURL(/\/orders\/GK-\d{6}-\d{5}/);
    await expect(page.getByText('Waiting for stock').first()).toBeVisible();

    const h = createDb(process.env.DATABASE_URL!, { max: 1 });
    const [north] = (await h.db.execute(
      sql`select id from locations where code = 'GK-BLR-N'`,
    )) as unknown as { id: string }[];
    await h.close();
    await page.context().clearCookies();
    await staffLogin(page, 'manager.gk-blr-n@gurukulam.test', `/store/${north!.id}/reorder`);
    await expect(page.getByTestId('backorders')).toContainText('CRAYONS-24');
  });
});
