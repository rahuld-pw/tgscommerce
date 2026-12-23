'use server';

import { packPreorder, unpackPreorder } from '@gk/core';
import { format, t } from '@/lib/i18n';
import { type FormState, runStore } from '@/server/admin-action';

const P = t.packAhead;
const paths = (loc: string) => [`/store/${loc}/pack-ahead`, `/store/${loc}`];

/** Pack ahead (D-170): set a pre-order's items aside in a bag. */
export const packPreorderAction = async (loc: string, preorderId: string, _: FormState) =>
  runStore(async (ctx) => {
    const r = await packPreorder(ctx, preorderId);
    return format(P.packedOk, { packNo: r.packNo });
  }, paths(loc));

export const unpackPreorderAction = async (loc: string, preorderId: string, _: FormState) =>
  runStore(async (ctx) => {
    await unpackPreorder(ctx, preorderId);
    return P.unpackedOk;
  }, paths(loc));
