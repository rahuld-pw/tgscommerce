import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Route } from 'next';
import { creditDetail } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { voidCreditAction } from '@/app/admin/credits-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageAdmin } from '@/server/admin-page';
import { env } from '@/server/env';

const C = t.credits;

export default async function CreditPage({
  params,
  searchParams,
}: PageProps<'/admin/credits/[id]'>) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { ctx } = await pageAdmin();
  const c = await creditDetail(ctx, env().CODE_PEPPER, id);
  if (!c) notFound();
  return (
    <div className="space-y-6">
      <Link href={'/admin/credits' as Route} className="text-sm text-brand-700 underline">
        ← {C.back}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{C.kinds[c.kind]}</h1>
        <Badge tone={c.status === 'active' ? 'success' : 'danger'}>{C.status[c.status]}</Badge>
      </div>
      <Card>
        <p className="text-sm text-ink-500">{C.code}</p>
        <p className="font-mono text-2xl font-bold tracking-widest" data-testid="credit-code">
          {c.code}
        </p>
        {sp.new && <p className="mt-1 text-sm text-success">{C.codeNew}</p>}
        <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-ink-500">{C.balance}</dt>
            <dd className="text-lg font-semibold tabular-nums" data-testid="credit-balance">
              {formatInr(c.balancePaise)}
            </dd>
          </div>
          <div>
            <dt className="text-ink-500">{C.initial}</dt>
            <dd className="tabular-nums">{formatInr(c.initialPaise)}</dd>
          </div>
          {c.schoolName && (
            <div>
              <dt className="text-ink-500">{C.school}</dt>
              <dd>{c.schoolName}</dd>
            </div>
          )}
          {c.customer && (
            <div>
              <dt className="text-ink-500">{C.customer}</dt>
              <dd>{c.customer}</dd>
            </div>
          )}
          {c.expiresAt && (
            <div>
              <dt className="text-ink-500">{C.expires}</dt>
              <dd>{dateTime(c.expiresAt)}</dd>
            </div>
          )}
          {c.note && (
            <div>
              <dt className="text-ink-500">{C.note}</dt>
              <dd>{c.note}</dd>
            </div>
          )}
        </dl>
      </Card>
      <Card>
        <CardTitle className="mb-3">{C.ledger}</CardTitle>
        <table className="w-full text-sm" data-testid="credit-moves">
          <tbody>
            {c.moves.map((m, i) => (
              <tr key={i}>
                <td>{dateTime(m.createdAt)}</td>
                <td>
                  {C.moves[m.kind as keyof typeof C.moves] ?? m.kind}
                  {m.orderNo ? ` · ${m.orderNo}` : ''}
                  {m.note ? ` · ${m.note}` : ''}
                </td>
                <td className="text-right tabular-nums">
                  {m.amountPaise > 0 ? '+' : '−'} {formatInr(Math.abs(m.amountPaise))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {c.status === 'active' && (
        <Card>
          <CardTitle className="mb-3">{C.void}</CardTitle>
          <AdminForm
            action={voidCreditAction.bind(null, c.id)}
            submitLabel={C.void}
            variant="danger"
          >
            <Field name="reason" label={C.voidReason} required />
          </AdminForm>
        </Card>
      )}
    </div>
  );
}
