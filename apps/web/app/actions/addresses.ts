'use server';

import { pinFromForm } from '@/lib/map-pin';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { DomainError, deleteAddress, saveAddress, setDefaultAddress } from '@gk/core';
import { logger } from '@gk/logger';
import type { GrowthState } from '@/app/actions/growth';
import { t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';

const A = t.addresses;
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const done = (message: string): GrowthState => {
  revalidatePath('/account/addresses');
  revalidatePath('/checkout');
  return { ok: true, message, at: Date.now() };
};

function fail(e: unknown): GrowthState {
  if (e instanceof z.ZodError)
    return {
      ok: false,
      message: `${t.checkout.errors.invalid} (${e.issues.map((i) => i.path.join('.')).join(', ')})`,
      at: Date.now(),
    };
  if (e instanceof DomainError) return { ok: false, message: e.message, at: Date.now() };
  logger.error({ err: e }, 'address action failed');
  return { ok: false, message: t.cart.errors.generic, at: Date.now() };
}

/** Add an address, or change one when the form carries its id. */
export async function saveMyAddressAction(_: GrowthState, fd: FormData): Promise<GrowthState> {
  const user = await requireUser('/account/addresses');
  try {
    const id = s(fd, 'addressId') || null;
    await saveAddress(
      db(),
      user.userId,
      {
        label: s(fd, 'label') || null,
        name: s(fd, 'name'),
        phone: s(fd, 'phone'),
        line1: s(fd, 'line1'),
        line2: s(fd, 'line2') || null,
        landmark: s(fd, 'landmark') || null,
        city: s(fd, 'city'),
        state: s(fd, 'state'),
        pincode: s(fd, 'pincode'),
        isDefault: fd.get('isDefault') === 'on' ? true : undefined,
        ...pinFromForm(fd),
      },
      id,
    );
    return done(id ? A.saved : A.added);
  } catch (e) {
    return fail(e);
  }
}

export async function defaultAddressAction(id: string, _: GrowthState): Promise<GrowthState> {
  const user = await requireUser('/account/addresses');
  try {
    await setDefaultAddress(db(), user.userId, id);
    return done(A.madeDefault);
  } catch (e) {
    return fail(e);
  }
}

export async function removeAddressAction(id: string, _: GrowthState): Promise<GrowthState> {
  const user = await requireUser('/account/addresses');
  try {
    await deleteAddress(db(), user.userId, id);
    return done(A.removed);
  } catch (e) {
    return fail(e);
  }
}
