import Link from 'next/link';
import type { Route } from 'next';
import { type AuditFilter, listAudit } from '@gk/core';
import { Button } from '@gk/ui';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageAdmin } from '@/server/admin-page';

const input = 'rounded-md border border-ink-300 px-3 py-1.5';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function json(v: unknown): string {
  return v === null || v === undefined ? '—' : JSON.stringify(v, null, 2);
}

export default async function AuditPage({ searchParams }: PageProps<'/admin/audit'>) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string).slice(0, 120) : '');
  const filter: AuditFilter = {
    entityType: one('entityType') || null,
    entityId: one('entityId') || null,
    action: one('action') || null,
    actor: one('actor') || null,
    from: DATE.test(one('from')) ? one('from') : null,
    to: DATE.test(one('to')) ? one('to') : null,
    before: Number.isInteger(Number(one('before'))) && one('before') ? Number(one('before')) : null,
  };
  const { ctx } = await pageAdmin();
  const { rows, nextBefore, entityTypes } = await listAudit(ctx, filter);
  const older = new URLSearchParams(
    Object.entries({ ...filter, before: nextBefore }).flatMap(([k, v]) =>
      v === null || v === undefined || v === '' ? [] : [[k, String(v)]],
    ),
  );
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.audit.title}</h1>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <label className="text-sm">
          <span className="block text-ink-700">{t.audit.entityType}</span>
          <select name="entityType" defaultValue={filter.entityType ?? ''} className={input}>
            <option value="">{t.audit.any}</option>
            {entityTypes.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-ink-700">{t.audit.entityId}</span>
          <input name="entityId" defaultValue={filter.entityId ?? ''} className={input} />
        </label>
        <label className="text-sm">
          <span className="block text-ink-700">{t.audit.action}</span>
          <input name="action" defaultValue={filter.action ?? ''} className={input} />
        </label>
        <label className="text-sm">
          <span className="block text-ink-700">{t.audit.actor}</span>
          <input name="actor" defaultValue={filter.actor ?? ''} className={input} />
        </label>
        <label className="text-sm">
          <span className="block text-ink-700">{t.reports.from}</span>
          <input type="date" name="from" defaultValue={filter.from ?? ''} className={input} />
        </label>
        <label className="text-sm">
          <span className="block text-ink-700">{t.reports.to}</span>
          <input type="date" name="to" defaultValue={filter.to ?? ''} className={input} />
        </label>
        <Button type="submit" variant="secondary">
          {t.audit.filter}
        </Button>
      </form>
      {!rows.length && <p className="text-sm text-ink-500">{t.audit.none}</p>}
      <ul className="space-y-2" data-testid="audit-rows">
        {rows.map((r) => (
          <li key={r.id} className="rounded-md border border-ink-300 p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p>
                <span className="font-mono font-medium">{r.action}</span> ·{' '}
                <span className="text-ink-700">
                  {r.entityType}
                  {r.entityId ? ` ${r.entityId}` : ''}
                </span>
              </p>
              <p className="text-ink-500">
                {dateTime(r.createdAt)} ·{' '}
                {r.actorType === 'user'
                  ? (r.actorLabel ?? r.actorId)
                  : `${t.audit.system} (${r.actorType})`}
                {r.ip ? ` · ${r.ip}` : ''}
              </p>
            </div>
            {(r.before !== null || r.after !== null) && (
              <details className="mt-2">
                <summary className="cursor-pointer text-brand-700">{t.audit.changes}</summary>
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  <div>
                    <p className="text-ink-500">{t.audit.before}</p>
                    <pre className="overflow-x-auto rounded bg-ink-50 p-2 text-xs">
                      {json(r.before)}
                    </pre>
                  </div>
                  <div>
                    <p className="text-ink-500">{t.audit.after}</p>
                    <pre className="overflow-x-auto rounded bg-ink-50 p-2 text-xs">
                      {json(r.after)}
                    </pre>
                  </div>
                </div>
              </details>
            )}
          </li>
        ))}
      </ul>
      {nextBefore && (
        <Link
          href={`/admin/audit?${older.toString()}` as Route}
          className="text-sm text-brand-700 underline"
        >
          {t.audit.older}
        </Link>
      )}
    </div>
  );
}
