import 'server-only';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { AdminContext } from '@gk/core';
import { createGeoProvider, type GeoProvider } from '@gk/geo';
import type { SessionUser } from '@gk/auth';
import { createNotifier, type Notifier } from '@gk/notifications';
import { createPayments, type PaymentProvider } from '@gk/payments';
import { createShipping, type Shipping } from '@gk/shipping';
import { createStorage, type StorageProvider } from '@gk/storage';
import { clientInfo } from './auth';
import { db } from './db';
import { env } from './env';

const g = globalThis as unknown as {
  __gkGeo?: GeoProvider;
  __gkStorage?: StorageProvider;
  __gkPayments?: PaymentProvider;
  __gkShipping?: Shipping;
  __gkNotifier?: Notifier;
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

export function payments(): PaymentProvider {
  g.__gkPayments ??= createPayments(env());
  return g.__gkPayments;
}

export function shipping(): Shipping {
  g.__gkShipping ??= createShipping(env());
  return g.__gkShipping;
}

export function notifier(): Notifier {
  g.__gkNotifier ??= createNotifier(env());
  return g.__gkNotifier;
}

/** What the outbox sender needs (job `notifications-send`). */
export function notifyDeps() {
  return { notifier: notifier(), pepper: env().CODE_PEPPER, appUrl: env().APP_URL };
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
