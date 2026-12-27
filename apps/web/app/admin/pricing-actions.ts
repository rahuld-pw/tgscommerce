'use server';

import { redirect } from 'next/navigation';
import type { Route } from 'next';
import {
  invalid,
  resolveScopeText,
  saveCampaign,
  saveCoupon,
  saveShippingRule,
  setCampaignActive,
} from '@gk/core';
import { fromIst } from '@gk/pricing';
import { t } from '@/lib/i18n';
import {
  bool,
  type FormState,
  int,
  list,
  paise,
  percentBp,
  runAdmin,
  str,
} from '@/server/admin-action';

const REVALIDATE = ['/admin', '/'];

/** IST wall-clock from a datetime-local / date input → instant. */
function istTime(fd: FormData, key: string): Date | undefined {
  const v = str(fd, key);
  if (v === undefined) return undefined;
  try {
    return fromIst(v);
  } catch {
    throw invalid(`${key}: not a date/time`);
  }
}

/** `%` → bp, `₹` → paise, by discount type. */
const amount = (fd: FormData, key: string, type: string) =>
  type === 'percent' ? percentBp(fd, key) : paise(fd, key);

function tierRows(fd: FormData) {
  const idx = [...fd.keys()]
    .map((k) => /^tier\.start\.(\d+)$/.exec(k)?.[1])
    .filter((x): x is string => x !== undefined);
  return idx
    .filter((i) => str(fd, `tier.start.${i}`) !== undefined)
    .map((i) => {
      const type = str(fd, `tier.type.${i}`) ?? 'percent';
      return {
        startsAt: istTime(fd, `tier.start.${i}`)!,
        endsAt: istTime(fd, `tier.end.${i}`) ?? null,
        discountType: type as 'percent' | 'flat',
        value: amount(fd, `tier.value.${i}`, type) ?? Number.NaN,
        maxDiscountPaise: paise(fd, `tier.cap.${i}`) ?? null,
        label: str(fd, `tier.label.${i}`) ?? null,
      };
    });
}

export async function saveCampaignAction(_: FormState, fd: FormData): Promise<FormState> {
  let created: string | null = null;
  const id = str(fd, 'id') ?? null;
  const state = await runAdmin(async (ctx) => {
    const tiers = tierRows(fd);
    if (tiers.length === 0) throw invalid('Add at least one tier');
    const scopes = await resolveScopeText(ctx, str(fd, 'scopes') ?? '');
    if (scopes.length === 0) throw invalid('Say what the offer applies to (e.g. “all”)');
    const r = await saveCampaign(ctx, {
      id,
      name: str(fd, 'name') ?? '',
      description: str(fd, 'description') ?? null,
      priority: int(fd, 'priority') ?? 0,
      stackableWithCoupons: bool(fd, 'stackableWithCoupons'),
      combinable: bool(fd, 'combinable'),
      active: bool(fd, 'active'),
      tiers,
      scopes,
    });
    if (r.approvalId) return t.approvals.offerHeld;
    if (!id) created = r.id;
  }, REVALIDATE);
  if (created) redirect(`/admin/offers/${created}` as Route);
  return state;
}

export async function toggleCampaignAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const active = str(fd, 'active') === 'true';
    await setCampaignActive(ctx, str(fd, 'id') ?? '', active);
    return active ? 'Activated' : 'Deactivated';
  }, REVALIDATE);
}

export async function saveCouponAction(_: FormState, fd: FormData): Promise<FormState> {
  let created: string | null = null;
  const id = str(fd, 'id') ?? null;
  const state = await runAdmin(async (ctx) => {
    const type = (str(fd, 'type') ?? 'flat') as 'percent' | 'flat' | 'free_shipping';
    const scopes = await resolveScopeText(ctx, str(fd, 'scopes') ?? '');
    const r = await saveCoupon(ctx, {
      id,
      code: str(fd, 'code') ?? '',
      description: str(fd, 'description') ?? null,
      type,
      value: type === 'free_shipping' ? 0 : (amount(fd, 'value', type) ?? Number.NaN),
      maxDiscountPaise: paise(fd, 'maxDiscount') ?? null,
      minOrderPaise: paise(fd, 'minOrder') ?? 0,
      startsAt: istTime(fd, 'startsAt') ?? new Date(),
      endsAt: istTime(fd, 'endsAt') ?? null,
      usageLimit: int(fd, 'usageLimit') ?? null,
      perUserLimit: int(fd, 'perUserLimit') ?? null,
      firstOrderOnly: bool(fd, 'firstOrderOnly'),
      stackableWithOffers: bool(fd, 'stackableWithOffers'),
      allowedSchoolIds: list(fd, 'schools'),
      allowedSegments: list(fd, 'segments'),
      active: bool(fd, 'active'),
      scopes,
    });
    if (!id) created = r.id;
  }, REVALIDATE);
  if (created) redirect(`/admin/coupons/${created}` as Route);
  return state;
}

export async function saveShippingRuleAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await saveShippingRule(ctx, {
      id: str(fd, 'id') ?? null,
      mode: (str(fd, 'mode') ?? 'courier') as 'courier',
      weightFromG: int(fd, 'weightFromG') ?? 0,
      weightToG: int(fd, 'weightToG') ?? null,
      feePaise: paise(fd, 'fee') ?? Number.NaN,
      stepG: int(fd, 'stepG') ?? null,
      stepFeePaise: paise(fd, 'stepFee') ?? null,
      freeAbovePaise: paise(fd, 'freeAbove') ?? null,
      priority: int(fd, 'priority') ?? 0,
      active: bool(fd, 'active'),
    });
  }, REVALIDATE);
}
