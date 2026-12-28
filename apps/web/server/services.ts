import 'server-only';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { after } from 'next/server';
import { type AdminContext, integrationEnv, runStockAlerts, sendOutbox } from '@gk/core';
import { logger } from '@gk/logger';
import { createGeoProvider, type GeoProvider } from '@gk/geo';
import type { SessionUser } from '@gk/auth';
import { createNotifier, linkedChannels, type Notifier, webPushEnabled } from '@gk/notifications';
import { type CustomerLogin, customerLoginMethods } from '@gk/auth/login-methods';
import { createPayments, type PaymentProvider } from '@gk/payments';
import { createShipping, type Shipping } from '@gk/shipping';
import { createStorage, type StorageProvider } from '@gk/storage';
import { parseServerEnv, type ServerEnv } from '@gk/validators';
import { clientInfo } from './auth';
import { db } from './db';
import { env } from './env';

interface Providers {
  version: string;
  env: ServerEnv;
  payments: PaymentProvider;
  shipping: Shipping;
  notifier: Notifier;
  geo: GeoProvider;
}

const g = globalThis as unknown as {
  __gkStorage?: StorageProvider;
  __gkProviders?: Providers;
};

/** Repo root (holds pnpm-workspace.yaml); relative STORAGE_LOCAL_DIR resolves against it. */
function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 5; i++) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    dir = path.dirname(dir);
  }
  return process.cwd();
}

/**
 * True when uploads go to the server's own disk on a serverless host (Vercel), where each
 * instance's disk is temporary: photos then vanish. Use Supabase Storage there.
 */
export function uploadsWillVanish(): boolean {
  return !!process.env.VERCEL && (env().STORAGE_PROVIDER ?? 'local') === 'local';
}

export function storage(): StorageProvider {
  g.__gkStorage ??= createStorage(env(), repoRoot());
  return g.__gkStorage;
}

/**
 * Payments, couriers and message senders, built from the env with the keys saved in
 * Admin → Integrations laid over it (D-104). Rebuilt when the saved settings change.
 */
export async function providers(): Promise<Providers> {
  const base = env();
  const { env: merged, version } = await integrationEnv(db(), {
    ...process.env,
    CODE_PEPPER: base.CODE_PEPPER,
    SETTINGS_ENCRYPTION_KEY: base.SETTINGS_ENCRYPTION_KEY,
  });
  if (g.__gkProviders?.version === version) return g.__gkProviders;
  let e: ServerEnv = base;
  try {
    e = parseServerEnv(merged);
  } catch (err) {
    // Saved settings that do not validate must not take the shop down: keep the plain env.
    logger.error({ err }, 'integration settings rejected; using the environment only');
  }
  g.__gkProviders = {
    version,
    env: e,
    payments: createPayments(e),
    shipping: createShipping(e),
    notifier: createNotifier(e),
    geo: safeGeo(e),
  };
  return g.__gkProviders;
}

/** The VAPID public key browsers subscribe with, or null when Web Push is not set up (D-107). */
export async function webPushPublicKey(): Promise<string | null> {
  const { env: e } = await providers();
  return webPushEnabled(e) ? e.WEB_PUSH_VAPID_PUBLIC_KEY!.trim() : null;
}

/** A Google key saved without the right settings must not break the location dialog. */
function safeGeo(e: ServerEnv): GeoProvider {
  try {
    return createGeoProvider(e);
  } catch (err) {
    logger.error({ err }, 'geocoder settings rejected; using nearest known pincodes');
    return createGeoProvider({ GEO_PROVIDER: 'none' });
  }
}

/** Reverse geocoder: env GEO_PROVIDER, or Google when its key is saved under Integrations. */
export const geo = async () => (await providers()).geo;
export const payments = async () => (await providers()).payments;
export const shipping = async () => (await providers()).shipping;
export const notifier = async () => (await providers()).notifier;

/**
 * Customer logins on offer (D-166): phone codes only once SMS can be sent (an SMS provider
 * linked under Integrations, Supabase auth, or the fake test provider).
 */
export async function customerLogin(): Promise<CustomerLogin> {
  const e = env();
  return customerLoginMethods(e.CUSTOMER_LOGIN, {
    authProvider: e.AUTH_PROVIDER,
    smsLinked: linkedChannels(await notifier()).includes('sms'),
  });
}
export const phoneLoginOn = async () => (await customerLogin()) !== 'email';

/** What the outbox sender needs (job `notifications-send`). */
export async function notifyDeps() {
  return { notifier: await notifier(), pepper: env().CODE_PEPPER, appUrl: env().APP_URL };
}

/**
 * Deliver queued messages right after the response, instead of waiting for the next
 * `notifications-send` run (only daily on Vercel Hobby). Safe to call often: the sender claims
 * rows with SKIP LOCKED, so this and the cron never send a message twice (D-107).
 */
export function sendSoon(): void {
  after(async () => {
    try {
      const res = await sendOutbox(db(), { ...(await notifyDeps()), limit: 25 });
      if (res.claimed) logger.info(res, 'notifications sent after request');
    } catch (err) {
      logger.warn({ err }, 'sending queued notifications failed; the cron job will retry');
    }
  });
}

/** Admin-service context for the signed-in staff user (permissions are checked by the service). */
export async function adminContext(user: SessionUser): Promise<AdminContext> {
  const info = await clientInfo();
  return {
    db: db(),
    actor: { userId: user.userId, roles: user.roles },
    ip: info.ip,
    userAgent: info.userAgent,
  };
}

/**
 * After stock comes in (receipt, transfer received, count, adjustment), tell customers waiting
 * for those items now instead of at the next `stock-alerts` run (D-168). Runs after the response.
 */
export function stockAlertsSoon(): void {
  after(async () => {
    try {
      const res = await runStockAlerts(db(), { limit: 500 });
      if (res.notified) await sendOutbox(db(), { ...(await notifyDeps()), limit: 100 });
    } catch (err) {
      logger.warn({ err }, 'stock alerts after a stock change failed; the cron job will retry');
    }
  });
}
