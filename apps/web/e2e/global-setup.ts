import { existsSync } from 'node:fs';
import { createDb, sql } from '@gk/db';

/**
 * Every test comes from the same address (localhost), so repeated local runs would trip the
 * per-IP limits (OTP 20/hour, coupon checks 20/10 min). Clear only per-IP counters for loopback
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
          where key like '%:ip:127.0.0.1' or key like '%:ip:::1' or key like '%:ip:::ffff:127.0.0.1'`,
    );
  } finally {
    await h.close();
  }
}
