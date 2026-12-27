'use server';

import { cancelApproval, decideApproval } from '@gk/core';
import { t } from '@/lib/i18n';
import { type FormState, runAdmin, str } from '@/server/admin-action';
import { fulfilmentDeps } from '@/server/fulfilment';

const A = t.approvals;
const PATHS = [
  '/admin/approvals',
  '/admin',
  '/admin/offers',
  '/admin/write-offs',
  '/admin/refunds',
];

/** Approve or reject a change another admin asked for (D-193). */
export async function decideApprovalAction(_: FormState, fd: FormData): Promise<FormState> {
  const approve = str(fd, 'decision') === 'approve';
  return runAdmin(async (ctx) => {
    const r = await decideApproval(
      ctx,
      str(fd, 'id') ?? '',
      { approve, note: str(fd, 'note') ?? null },
      { fulfilment: fulfilmentDeps },
    );
    return r.status === 'failed' ? A.failed : approve ? A.approved : A.rejected;
  }, PATHS);
}

export async function cancelApprovalAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await cancelApproval(ctx, str(fd, 'id') ?? '');
    return A.withdrawn;
  }, PATHS);
}
