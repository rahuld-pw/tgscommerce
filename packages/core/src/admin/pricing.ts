import { approvalLimits, offerNeedsApproval, requestApproval } from './approval-base';
import { schema, sql, type Tx } from '@gk/db';
import { validateTiers } from '@gk/pricing';
import {
  type CampaignInput,
  campaignInputSchema,
  type CouponInput,
  couponInputSchema,
  type ScopeInput,
  type ShippingRuleInput,
  shippingRuleInputSchema,
} from '@gk/validators';
import { invalid, notFound } from '../errors';
import { pricingChanged } from '../pricing/load';
import { couponSegments } from '../pricing/quote';
import { uuidArray } from '../sql';
import { type AdminContext, adminTx } from './tx';

/** Check every scope target exists (categories, products, SKUs, kits, schools). */
async function assertScopeTargets(tx: Tx, scopes: readonly ScopeInput[]) {
  const tables = {
    category: 'categories',
    product: 'products',
    sku: 'skus',
    kit: 'kits',
    school: 'schools',
  } as const;
  for (const [kind, table] of Object.entries(tables)) {
    const ids = [
      ...new Set(scopes.filter((s) => s.scope === kind && s.refId).map((s) => s.refId!)),
    ];
    if (ids.length === 0) continue;
    const key = kind === 'kit' ? sql.raw('sku_id') : sql.raw('id');
    const rows = (await tx.execute(
      sql`select ${key}::text as id from ${sql.raw(table)} where ${key} = any(${uuidArray(ids)})`,
    )) as unknown as { id: string }[];
    const found = new Set(rows.map((r) => r.id));
    const missing = ids.filter((id) => !found.has(id));
    if (missing.length) throw invalid(`unknown ${kind} in scope`, { missing });
  }
}

// ---------------------------------------------------------------- offer campaigns

/** Create or update a campaign; tiers and scopes are replaced as a whole. */
export async function saveCampaign(
  ctx: AdminContext,
  raw: CampaignInput & { id?: string | null },
  opts: {
    /** Set only by `decideApproval` once a second admin agreed (D-193). */ approved?: boolean;
  } = {},
): Promise<{ id: string | null; approvalId: string | null }> {
  const input = campaignInputSchema.parse(raw);
  const tiers = [...input.tiers].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const problems = validateTiers(
    tiers.map((t) => ({
      ...t,
      endsAt: t.endsAt ?? null,
      maxDiscountPaise: t.maxDiscountPaise ?? null,
    })),
  );
  if (problems.length) throw invalid('tiers are invalid', { problems });
  const result = await adminTx(ctx, 'pricing.write', async (tx, audit) => {
    await assertScopeTargets(tx, input.scopes);
    // Deep discounts wait for a second admin (D-193); the live offer stays as it was meanwhile.
    if (!opts.approved && offerNeedsApproval(tiers, await approvalLimits(tx))) {
      const deepest = tiers
        .map((t) => (t.discountType === 'percent' ? `${t.value / 100}%` : `₹${t.value / 100}`))
        .join(', ');
      const approvalId = await requestApproval(tx, {
        kind: 'offer',
        entityId: raw.id ?? null,
        summary: `${raw.id ? 'Change' : 'Create'} offer “${input.name}”: ${deepest} off`,
        payload: { ...raw, id: raw.id ?? null },
        requestedBy: ctx.actor.userId,
      });
      await audit({
        action: 'offer_campaign.approval_requested',
        entityType: 'approval_request',
        entityId: approvalId,
        after: { name: input.name, campaignId: raw.id ?? null },
      });
      return { id: raw.id ?? null, approvalId, held: true as const };
    }
    const values = {
      name: input.name,
      description: input.description ?? null,
      priority: input.priority,
      stackableWithCoupons: input.stackableWithCoupons,
      combinable: input.combinable,
      active: input.active,
    };
    let id = raw.id ?? null;
    let before: unknown = null;
    if (id) {
      const [row] = await tx
        .select()
        .from(schema.offerCampaigns)
        .where(sql`${schema.offerCampaigns.id} = ${id}`)
        .for('update');
      if (!row) throw notFound('campaign');
      before = { ...row, ...(await campaignChildren(tx, id)) };
      await tx
        .update(schema.offerCampaigns)
        .set({ ...values, updatedAt: new Date() })
        .where(sql`${schema.offerCampaigns.id} = ${id}`);
      await tx.delete(schema.offerTiers).where(sql`${schema.offerTiers.campaignId} = ${id}`);
      await tx.delete(schema.offerScopes).where(sql`${schema.offerScopes.campaignId} = ${id}`);
    } else {
      const [row] = await tx
        .insert(schema.offerCampaigns)
        .values({ ...values, createdBy: ctx.actor.userId })
        .returning({ id: schema.offerCampaigns.id });
      id = row!.id;
    }
    await tx.insert(schema.offerTiers).values(
      tiers.map((t) => ({
        campaignId: id!,
        startsAt: t.startsAt,
        endsAt: t.endsAt ?? null,
        discountType: t.discountType,
        value: t.value,
        maxDiscountPaise: t.maxDiscountPaise ?? null,
        label: t.label || null,
      })),
    );
    await tx
      .insert(schema.offerScopes)
      .values(input.scopes.map((s) => ({ campaignId: id!, ...s })));
    await audit({
      action: before ? 'offer_campaign.update' : 'offer_campaign.create',
      entityType: 'offer_campaign',
      entityId: id,
      before,
      after: { ...values, tiers, scopes: input.scopes },
    });
    return { id: id as string | null, approvalId: null as string | null, held: false as const };
  });
  if (!result.held) pricingChanged();
  return { id: result.id, approvalId: result.approvalId };
}

async function campaignChildren(tx: Tx, id: string) {
  const [tiers, scopes] = await Promise.all([
    tx
      .select()
      .from(schema.offerTiers)
      .where(sql`${schema.offerTiers.campaignId} = ${id}`),
    tx
      .select()
      .from(schema.offerScopes)
      .where(sql`${schema.offerScopes.campaignId} = ${id}`),
  ]);
  return { tiers, scopes };
}

export async function setCampaignActive(ctx: AdminContext, id: string, active: boolean) {
  await adminTx(ctx, 'pricing.write', async (tx, audit) => {
    const [row] = await tx
      .update(schema.offerCampaigns)
      .set({ active, updatedAt: new Date() })
      .where(sql`${schema.offerCampaigns.id} = ${id}`)
      .returning({ id: schema.offerCampaigns.id });
    if (!row) throw notFound('campaign');
    await audit({
      action: active ? 'offer_campaign.activate' : 'offer_campaign.deactivate',
      entityType: 'offer_campaign',
      entityId: id,
      after: { active },
    });
  });
  pricingChanged();
}

// ---------------------------------------------------------------- coupons

export async function saveCoupon(ctx: AdminContext, raw: CouponInput & { id?: string | null }) {
  const input = couponInputSchema.parse(raw);
  const unknownSegment = input.allowedSegments?.find(
    (s) => !(couponSegments as readonly string[]).includes(s),
  );
  if (unknownSegment) throw invalid(`unknown segment ${unknownSegment}`);
  const result = await adminTx(ctx, 'pricing.write', async (tx, audit) => {
    await assertScopeTargets(tx, input.scopes);
    if (input.allowedSchoolIds?.length)
      await assertScopeTargets(
        tx,
        input.allowedSchoolIds.map((refId) => ({ scope: 'school' as const, refId, grade: null })),
      );
    const values = {
      code: input.code,
      description: input.description ?? null,
      type: input.type,
      value: input.type === 'free_shipping' ? 0 : input.value,
      maxDiscountPaise: input.type === 'percent' ? (input.maxDiscountPaise ?? null) : null,
      minOrderPaise: input.minOrderPaise,
      startsAt: input.startsAt,
      endsAt: input.endsAt ?? null,
      usageLimit: input.usageLimit ?? null,
      perUserLimit: input.perUserLimit ?? null,
      firstOrderOnly: input.firstOrderOnly,
      stackableWithOffers: input.stackableWithOffers,
      allowedSchoolIds: input.allowedSchoolIds?.length ? input.allowedSchoolIds : null,
      allowedSegments: input.allowedSegments?.length ? input.allowedSegments : null,
      active: input.active,
    };
    let id = raw.id ?? null;
    let before: unknown = null;
    if (id) {
      const [row] = await tx
        .select()
        .from(schema.coupons)
        .where(sql`${schema.coupons.id} = ${id}`)
        .for('update');
      if (!row) throw notFound('coupon');
      const scopes = await tx
        .select()
        .from(schema.couponScopes)
        .where(sql`${schema.couponScopes.couponId} = ${id}`);
      before = { ...row, scopes };
      await tx
        .update(schema.coupons)
        .set({ ...values, updatedAt: new Date() })
        .where(sql`${schema.coupons.id} = ${id}`);
      await tx.delete(schema.couponScopes).where(sql`${schema.couponScopes.couponId} = ${id}`);
    } else {
      const [row] = await tx
        .insert(schema.coupons)
        .values(values)
        .returning({ id: schema.coupons.id });
      id = row!.id;
    }
    if (input.scopes.length)
      await tx
        .insert(schema.couponScopes)
        .values(input.scopes.map((s) => ({ couponId: id!, ...s })));
    await audit({
      action: before ? 'coupon.update' : 'coupon.create',
      entityType: 'coupon',
      entityId: id,
      before,
      after: { ...values, scopes: input.scopes },
    });
    return { id };
  });
  pricingChanged();
  return result;
}

// ---------------------------------------------------------------- shipping fee rules

export async function saveShippingRule(
  ctx: AdminContext,
  raw: ShippingRuleInput & { id?: string | null },
) {
  const input = shippingRuleInputSchema.parse(raw);
  const values = {
    mode: input.mode,
    weightFromG: input.weightFromG,
    weightToG: input.weightToG ?? null,
    feePaise: input.feePaise,
    stepG: input.stepG ?? null,
    stepFeePaise: input.stepFeePaise ?? null,
    freeAbovePaise: input.freeAbovePaise ?? null,
    priority: input.priority,
    active: input.active,
  };
  const result = await adminTx(ctx, 'pricing.write', async (tx, audit) => {
    if (raw.id) {
      const [before] = await tx
        .select()
        .from(schema.shippingFeeRules)
        .where(sql`${schema.shippingFeeRules.id} = ${raw.id}`)
        .for('update');
      if (!before) throw notFound('shipping rule');
      await tx
        .update(schema.shippingFeeRules)
        .set({ ...values, updatedAt: new Date() })
        .where(sql`${schema.shippingFeeRules.id} = ${raw.id}`);
      await audit({
        action: 'shipping_rule.update',
        entityType: 'shipping_fee_rule',
        entityId: raw.id,
        before,
        after: values,
      });
      return { id: raw.id };
    }
    const [row] = await tx
      .insert(schema.shippingFeeRules)
      .values(values)
      .returning({ id: schema.shippingFeeRules.id });
    await audit({
      action: 'shipping_rule.create',
      entityType: 'shipping_fee_rule',
      entityId: row!.id,
      after: values,
    });
    return { id: row!.id };
  });
  pricingChanged();
  return result;
}
