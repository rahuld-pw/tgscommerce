import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { myPreorders, packedPreorders } from '@gk/core';
import { Badge, Card } from '@gk/ui';
import { gradeLabel } from '@gk/validators';
import { addBooklistAction, cancelPreorderAction } from '@/app/actions/growth';
import { InlineForm } from '@/components/account/inline-form';
import { EmptyState, PageHead } from '@/components/account/page-head';
import { BookIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { classesReady } from '@/server/classes';

const P = t.growth.preorders;
const TONE = {
  open: 'warning',
  notified: 'success',
  converted: 'info',
  cancelled: 'neutral',
} as const;

export const metadata: Metadata = { title: P.title, robots: { index: false } };

export default async function PreordersPage() {
  await classesReady();
  const user = await requireUser('/account/preorders');
  const rows = await myPreorders(db(), user.userId);
  const packs = await packedPreorders(
    db(),
    rows.map((r) => r.id),
  );
  return (
    <div className="space-y-4">
      <PageHead title={P.title} />
      {rows.length === 0 && (
        <EmptyState
          icon={BookIcon}
          text={P.empty}
          cta={{ href: '/booklists', label: t.growth.nav.booklists }}
        />
      )}
      {rows.map((p) => (
        <Card key={p.id} className="space-y-3 rounded-3xl" data-testid="preorder">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <Link
                href={`/booklists/${p.booklistId}` as Route}
                className="font-semibold hover:text-brand-700"
              >
                {p.booklistTitle}
              </Link>
              <p className="text-xs text-ink-500">
                {p.schoolName} · {gradeLabel(p.grade)}
                {p.studentName ? ` · ${p.studentName}` : ''}
              </p>
            </div>
            <Badge tone={TONE[p.status]}>{P.statuses[p.status]}</Badge>
          </div>
          <ul className="flex flex-wrap gap-1.5 text-xs">
            {p.items.map((i) => (
              <li key={i.skuId} className="rounded-full bg-canvas px-3 py-1 ring-1 ring-ink-300/60">
                {i.title} × {i.quantity}
              </li>
            ))}
          </ul>
          {packs.get(p.id) && (
            <p className="text-sm font-medium text-emerald-700" data-testid="preorder-packed">
              {format(t.packAhead.shopperPacked, {
                packNo: packs.get(p.id)!.packNo,
                store: packs.get(p.id)!.storeName,
              })}
            </p>
          )}
          {(p.status === 'open' || p.status === 'notified') && (
            <div className="flex flex-wrap gap-3">
              {p.status === 'notified' && (
                <InlineForm
                  action={addBooklistAction.bind(null, p.booklistId)}
                  submitLabel={P.addToCart}
                >
                  <input type="hidden" name="preorderId" value={p.id} />
                  {p.items.map((i) => (
                    <input key={i.skuId} type="hidden" name="skuId" value={i.skuId} />
                  ))}
                </InlineForm>
              )}
              <InlineForm
                action={cancelPreorderAction.bind(null, p.id)}
                submitLabel={P.cancel}
                variant="secondary"
              />
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}
