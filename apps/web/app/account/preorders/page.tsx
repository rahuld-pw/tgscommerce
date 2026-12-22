import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { myPreorders } from '@gk/core';
import { Badge, Card } from '@gk/ui';
import { gradeLabel } from '@gk/validators';
import { addBooklistAction, cancelPreorderAction } from '@/app/actions/growth';
import { InlineForm } from '@/components/account/inline-form';
import { t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';

const P = t.growth.preorders;
const TONE = {
  open: 'warning',
  notified: 'success',
  converted: 'info',
  cancelled: 'neutral',
} as const;

export const metadata: Metadata = { title: P.title, robots: { index: false } };

export default async function PreordersPage() {
  const user = await requireUser('/account/preorders');
  const rows = await myPreorders(db(), user.userId);
  return (
    <div className="space-y-3">
      <h1 className="text-2xl font-semibold">{P.title}</h1>
      {rows.length === 0 && (
        <Card>
          <p className="text-sm text-ink-500">{P.empty}</p>
        </Card>
      )}
      {rows.map((p) => (
        <Card key={p.id} className="space-y-3" data-testid="preorder">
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
              <li key={i.skuId} className="rounded-full bg-ink-100 px-2.5 py-1">
                {i.title} × {i.quantity}
              </li>
            ))}
          </ul>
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
