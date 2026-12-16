import 'server-only';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { type AdminContext, integrationEnv } from '@gk/core';
import { logger } from '@gk/logger';
import { createGeoProvider, type GeoProvider } from '@gk/geo';
import type { SessionUser } from '@gk/auth';
import { createNotifier, type Notifier } from '@gk/notifications';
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
}

const g = globalThis as unknown as {
  __gkGeo?: GeoProvider;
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

export function geo(): GeoProvider {
  g.__gkGeo ??= createGeoProvider(env());
  return g.__gkGeo;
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
  };
  return g.__gkProviders;
}

export const payments = async () => (await providers()).payments;
export const shipping = async () => (await providers()).shipping;
export const notifier = async () => (await providers()).notifier;

/** What the outbox sender needs (job `notifications-send`). */
export async function notifyDeps() {
  return { notifier: await notifier(), pepper: env().CODE_PEPPER, appUrl: env().APP_URL };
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
