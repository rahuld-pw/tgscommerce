import Link from 'next/link';
import type { Route } from 'next';
import { listOutbox, OUTBOX_CHANNELS, OUTBOX_STATUSES, type OutboxFilter } from '@gk/core';
import { Badge, Button } from '@gk/ui';
import { AdminForm } from '@/components/admin/admin-form';
import { format, t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageAdmin } from '@/server/admin-page';
import { retryNotificationAction } from '../notify-actions';
import { NotifyTabs } from './tabs';

const input = 'rounded-md border border-ink-300 px-3 py-1.5';
const TONE = { sent: 'success', queued: 'info', failed: 'warning', skipped: 'neutral' } as const;

export default async function OutboxPage({ searchParams }: PageProps<'/admin/notifications'>) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : '');
  const status = (OUTBOX_STATUSES as readonly string[]).includes(one('status'))
    ? (one('status') as OutboxFilter['status'])
    : null;
  const channel = (OUTBOX_CHANNELS as readonly string[]).includes(one('channel'))
    ? (one('channel') as OutboxFilter['channel'])
    : null;
  const q = one('q').slice(0, 80);
  const page = Math.max(1, Math.floor(Number(one('page')) || 1));
  const { ctx } = await pageAdmin();
  const { rows, hasMore, counts } = await listOutbox(ctx, { status, channel, q, page });
  const link = (p: number) => {
    const u = new URLSearchParams();
    if (status) u.set('status', status);
    if (channel) u.set('channel', channel);
    if (q) u.set('q', q);
    u.set('page', String(p));
    return `/admin/notifications?${u.toString()}` as Route;
  };
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.notify.title}</h1>
      <NotifyTabs current="outbox" />
      <p className="text-sm text-ink-700">
        {format(t.notify.last7, {
          sent: counts.sent ?? 0,
          queued: counts.queued ?? 0,
          failed: counts.failed ?? 0,
          skipped: counts.skipped ?? 0,
        })}
      </p>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <select
          name="status"
          defaultValue={status ?? ''}
          className={input}
          aria-label={t.admin.status}
        >
          <option value="">{t.notify.anyStatus}</option>
          {OUTBOX_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t.notify.status[s]}
            </option>
          ))}
        </select>
        <select
          name="channel"
          defaultValue={channel ?? ''}
          className={input}
          aria-label={t.notify.channel.sms}
        >
          <option value="">{t.notify.anyChannel}</option>
          {OUTBOX_CHANNELS.map((c) => (
            <option key={c} value={c}>
              {t.notify.channel[c]}
            </option>
          ))}
        </select>
        <input
          name="q"
          defaultValue={q}
          placeholder={t.notify.search}
          aria-label={t.notify.search}
          className={input}
        />
        <Button type="submit" variant="secondary">
          {t.notify.filter}
        </Button>
      </form>
      {!rows.length && <p className="text-sm text-ink-500">{t.notify.none}</p>}
      <ul className="space-y-2" data-testid="outbox">
        {rows.map((r) => (
          <li key={r.id} className="rounded-md border border-ink-300 p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p>
                <span className="font-medium">
                  {t.notify.channel[r.channel as keyof typeof t.notify.channel] ?? r.channel}
                </span>{' '}
                · <span className="font-mono">{r.templateKey}</span>
                {r.orderNo ? ` · ${r.orderNo}` : ''} · {r.toAddress}
              </p>
              <Badge tone={TONE[r.status as keyof typeof TONE] ?? 'neutral'}>
                {t.notify.status[r.status as keyof typeof t.notify.status] ?? r.status}
              </Badge>
            </div>
            <p className="text-ink-500">
              {t.notify.created} {dateTime(r.createdAt)}
              {r.sentAt && ` · ${t.notify.sent} ${dateTime(r.sentAt)}`}
              {r.status === 'queued' &&
                r.attempts > 0 &&
                ` · ${t.notify.nextTry} ${dateTime(r.nextAttemptAt)}`}
              {` · ${t.notify.attempts}: ${r.attempts}`}
            </p>
            {r.error && (
              <p className="text-danger">
                {t.notify.error}: {r.error}
              </p>
            )}
            {(r.status === 'failed' || r.status === 'skipped') && (
              <AdminForm
                action={retryNotificationAction}
                className="mt-2"
                variant="secondary"
                submitLabel={t.notify.retry}
              >
                <input type="hidden" name="id" value={r.id} />
              </AdminForm>
            )}
          </li>
        ))}
      </ul>
      <div className="flex gap-4 text-sm">
        {page > 1 && (
          <Link href={link(page - 1)} className="text-brand-700 underline">
            {t.notify.newer}
          </Link>
        )}
        {hasMore && (
          <Link href={link(page + 1)} className="text-brand-700 underline">
            {t.notify.older}
          </Link>
        )}
      </div>
    </div>
  );
}
