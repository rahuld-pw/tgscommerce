'use server';

import { resetShopData, RESET_GROUPS } from '@gk/core';
import { format, t } from '@/lib/i18n';
import { type FormState, runAdmin } from '@/server/admin-action';
import { catalogListsChanged } from '@/server/categories';
import { marketingChanged } from '@/server/marketing';
import { seasonChanged } from '@/server/season';

/** Empty the chosen parts of the shop (super admins, D-197). */
export async function resetShopAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      const r = await resetShopData(ctx, {
        groups: fd.getAll('groups').map(String),
        confirm: String(fd.get('confirm') ?? ''),
      });
      catalogListsChanged();
      marketingChanged();
      seasonChanged();
      return format(t.reset.done, {
        groups: r.groups.map((g) => t.reset.groups[g].title).join(', '),
        n: RESET_GROUPS.reduce((a, g) => a + (r.removed[g] ?? 0), 0),
      });
    },
    ['/', '/admin'],
  );
}
