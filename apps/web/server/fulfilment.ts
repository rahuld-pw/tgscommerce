import 'server-only';
import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  type CourierOptions,
  courierOptions,
  DomainError,
  type FulfilmentActor,
  type FulfilmentDeps,
  invalid,
  type ShipmentDetailView,
} from '@gk/core';
import type { SessionUser } from '@gk/auth';
import { logger } from '@gk/logger';
import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES, sniffImageType } from '@gk/storage';
import type { FormState } from './admin-action';
import { panelAccess } from '@gk/auth/roles';
import { redirect } from 'next/navigation';
import { clientInfo, requireUser } from './auth';
import { db } from './db';
import { env } from './env';
import { payments, sendSoon, shipping, storage } from './services';
import { reportError } from './report-error';

export async function fulfilmentDeps(): Promise<FulfilmentDeps> {
  return {
    db: db(),
    payments: await payments(),
    pepper: env().CODE_PEPPER,
    shipping: await shipping(),
  };
}

export type UserActor = FulfilmentActor & { kind: 'user' };

export async function fulfilmentActor(user: SessionUser): Promise<UserActor> {
  const info = await clientInfo();
  return {
    kind: 'user',
    user: { userId: user.userId, roles: user.roles },
    ip: info.ip,
    userAgent: info.userAgent,
  };
}

type Panel = 'store' | 'agent' | 'admin';
type Who = Panel | Panel[] | 'customer';

/** Signed-in user with access to at least one of the panels (else the forbidden page). */
async function requireAnyPanel(panels: Panel[]): Promise<SessionUser> {
  const user = await requireUser(`/${panels[0]}`);
  const access = panelAccess(user);
  if (!panels.some((p) => access[p])) redirect('/forbidden');
  return user;
}

/**
 * Run a fulfilment mutation from a form. The panel check only gates the page family; every
 * core service checks the actor's role for the shipment itself.
 */
export async function runFx(
  who: Who,
  fn: (deps: FulfilmentDeps, actor: UserActor) => Promise<string | void>,
  revalidate: string[] = [],
): Promise<FormState> {
  const user =
    who === 'customer'
      ? await requireUser('/account/orders')
      : await requireAnyPanel(Array.isArray(who) ? who : [who]);
  const actor = await fulfilmentActor(user);
  try {
    const message = (await fn(await fulfilmentDeps(), actor)) ?? 'Saved';
    sendSoon();
    for (const p of [...revalidate, '/store', '/agent', '/admin']) revalidatePath(p, 'layout');
    return { ok: true, message, at: Date.now() };
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, message: e.message, at: Date.now() };
    if (e instanceof z.ZodError)
      return {
        ok: false,
        message: 'Please fix these fields',
        errors: e.issues.map((i) => `${i.path.join('.') || 'form'}: ${i.message}`),
        at: Date.now(),
      };
    logger.error({ err: e, who }, 'fulfilment action failed');
    void reportError(e, { area: 'fulfilment' });
    return { ok: false, message: 'Something went wrong', at: Date.now() };
  }
}

/** Proof photos: images only (magic bytes), 5 MB each, at most 4 per upload. */
const MAX_PHOTOS = 4;

/**
 * Store delivery / open-box photos privately under `pod/<shipmentId>/…`. They are served only
 * by /api/v1/proofs/* to people who can see the shipment.
 */
export async function saveProofPhotos(shipmentId: string, files: FormDataEntryValue[]) {
  const real = files.filter((f): f is File => typeof f !== 'string' && f.size > 0);
  if (real.length > MAX_PHOTOS) throw invalid(`at most ${MAX_PHOTOS} photos`);
  const keys: string[] = [];
  for (const f of real) {
    if (f.size > MAX_IMAGE_BYTES) throw invalid('each photo must be under 5 MB');
    const bytes = new Uint8Array(await f.arrayBuffer());
    const type = sniffImageType(bytes);
    const ext = type ? ALLOWED_IMAGE_TYPES[type] : undefined;
    if (!type || !ext) throw invalid('photos must be JPEG, PNG, WebP or AVIF');
    const key = `pod/${shipmentId}/${randomUUID()}.${ext}`;
    await storage().putPrivate(key, bytes, type);
    keys.push(key);
  }
  return keys;
}

/** Booking options for a courier shipment waiting for an AWB (null otherwise or on error). */
export async function courierPanelData(
  v: ShipmentDetailView,
  user: SessionUser,
): Promise<{ options: CourierOptions | null; simulate: boolean }> {
  const e = env();
  const simulate =
    !!(await shipping()).get('fake') &&
    (e.NODE_ENV !== 'production' || !!e.FAKE_AUTH_ALLOW_IN_PRODUCTION);
  if (v.mode !== 'courier' || v.status !== 'ready_to_ship') return { options: null, simulate };
  try {
    const options = await courierOptions(await fulfilmentDeps(), await fulfilmentActor(user), {
      shipmentId: v.id,
    });
    return { options, simulate };
  } catch (err) {
    logger.warn({ err, shipmentId: v.id }, 'courier options failed');
    return { options: null, simulate };
  }
}
