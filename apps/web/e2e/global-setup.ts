import { existsSync } from 'node:fs';
import { createDb, sql } from '@gk/db';

/**
 * Every test comes from the same address (localhost), so repeated local runs would trip the
 * per-IP limits (OTP 20/hour, coupon checks 20/10 min), and the seeded staff would trip the pickup
 * code-lookup limit. Clear only per-IP counters for loopback
 * addresses; per-phone and per-account limits stay as they are.
 */
export default async function globalSetup() {
  const rootEnv = new URL('../../../.env', import.meta.url).pathname;
  if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
  if (!process.env.DATABASE_URL) return;
  const h = createDb(process.env.DATABASE_URL, { max: 1 });
  try {
    await h.db.execute(
      sql`delete from rate_limits
          where key like '%:ip:127.0.0.1' or key like '%:ip:::1' or key like '%:ip:::ffff:127.0.0.1'
             or key like '%:ip:198.51.100.%'
             or key like 'pickup-lookup:%'`,
    );
    // Integration settings saved by an earlier run would switch providers away from the fakes.
    await h.db.execute(sql`delete from integration_settings`);
    // Orders from earlier runs keep their stock held; top up what the flows buy so reruns work
    // (shirts and bottles at the North store for pickup/own delivery, at the warehouse for couriers;
    // pencils for the bulk quote in trade.spec.ts, which reserves 20).
    // Through a ledger row, so levels still rebuild from the ledger.
    await h.db.execute(sql`
      with want as (
        select il.sku_id, il.location_id, greatest(0, case when s.sku_code = 'PENCILS-HB' then 40 else 20 end
                                - (il.on_hand - il.reserved)) as add
          from inventory_levels il
          join skus s on s.id = il.sku_id
          join locations l on l.id = il.location_id
         where s.sku_code in ('SHIRT-22', 'BOTTLE', 'PENCILS-HB') and l.code in ('GK-BLR-N', 'CWH-BLR')
      ), moved as (
        insert into inventory_movements
          (sku_id, location_id, type, qty_on_hand_delta, qty_reserved_delta, ref_type, reason, actor_type)
        select sku_id, location_id, 'adjustment', add, 0, 'adjustment', 'e2e top-up', 'system'
          from want where add > 0
        returning sku_id, location_id, qty_on_hand_delta
      )
      update inventory_levels il set on_hand = il.on_hand + m.qty_on_hand_delta
        from moved m where il.sku_id = m.sku_id and il.location_id = m.location_id`);
  } finally {
    await h.close();
  }
}
