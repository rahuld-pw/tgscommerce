import { QrScanButton } from '@/components/fulfilment/qr-scan';
import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { agentDrops, shipmentDetail } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { ContactButtons } from '@/components/agent/contact-buttons';
import { ChevronLeftIcon, PinIcon, WalletIcon } from '@/components/icons';
import {
  completeDeliveryAction,
  dispatchAction,
  failDeliveryAction,
  openBoxAction,
  resendOtpAction,
} from '@/app/actions/fulfilment';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Select } from '@/components/admin/fields';
import { GpsFields } from '@/components/fulfilment/gps-fields';
import { LiveShare } from '@/components/tracking/live-share';
import { formatInr } from '@/lib/catalog-format';
import { shipmentTone } from '@/lib/fulfilment-format';
import { format, t } from '@/lib/i18n';
import { orNotFound } from '@/server/admin-page';
import { requirePanel } from '@/server/auth';
import { db } from '@/server/db';

const FAIL_REASONS = Object.keys(t.agent.failReasons) as (keyof typeof t.agent.failReasons)[];

export default async function AgentDropPage({ params }: PageProps<'/agent/[shipmentId]'>) {
  const { shipmentId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(shipmentId)) notFound();
  const user = await requirePanel('agent', '/agent');
  const v = await orNotFound(shipmentDetail(db(), user, shipmentId));
  if (!v.as.includes('agent')) notFound();
  const drop = (await agentDrops(db(), user)).find((d) => d.id === v.id);
  const out = v.status === 'out_for_delivery';
  return (
    <div className="space-y-4">
      <Link
        href={'/agent' as Route}
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"
      >
        <ChevronLeftIcon className="size-4" />
        {t.agent.back}
      </Link>
      <section className="overflow-hidden rounded-3xl bg-white shadow-card ring-1 ring-ink-300/60">
        <div className="bg-gradient-to-br from-ink-900 via-accent-900 to-accent-700 px-5 py-4 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-display text-xl font-extrabold text-white sm:text-2xl">
                {format(t.agent.drop, { no: v.shipmentNo })}
              </h1>
              <p className="mt-0.5 text-sm text-white/75">{v.customerName}</p>
            </div>
            <Badge tone={shipmentTone(v.status)} data-testid="drop-status">
              {t.orders.shipmentStatus[v.status]}
            </Badge>
          </div>
        </div>
        <div className="space-y-3 p-4 text-sm">
          {drop && (
            <p className="flex items-start gap-2 text-ink-700">
              <PinIcon className="mt-0.5 size-4 shrink-0 text-ink-500" />
              {drop.addressText}
            </p>
          )}
          {drop && drop.collectPaise > 0 && (
            <p className="flex items-center gap-2 rounded-xl bg-warning/10 px-3 py-2 font-semibold text-warning">
              <WalletIcon className="size-4" />
              {format(t.agent.collect, { amount: formatInr(drop.collectPaise) })}
            </p>
          )}
          <ContactButtons
            phone={v.customerPhone}
            mapUrl={drop?.mapUrl ?? null}
            pinned={drop?.pinned ?? false}
          />
          {out && v.mode === 'own_delivery' && <LiveShare shipmentId={v.id} />}
          <div className="border-t border-ink-100 pt-3">
            <p className="mb-2 text-xs font-bold tracking-[0.12em] text-ink-500 uppercase">
              {t.agent.items}
            </p>
            <ul className="divide-y divide-ink-100 rounded-2xl bg-canvas ring-1 ring-ink-300/50">
              {v.items.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <span className="min-w-0 font-medium text-ink-900">{i.name}</span>
                  <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-xs font-bold tabular-nums ring-1 ring-ink-300/60">
                    × {i.quantity}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {v.next.includes('out_for_delivery') && (
        <AdminForm action={dispatchAction} submitLabel={t.agent.start}>
          <input type="hidden" name="shipmentId" value={v.id} />
          <input type="hidden" name="version" value={v.version} />
        </AdminForm>
      )}

      {out && v.openBox && (
        <Card>
          <CardTitle>{t.agent.openBox}</CardTitle>
          <p className="text-xs text-ink-500">{t.agent.openBoxHint}</p>
          <AdminForm
            action={openBoxAction}
            encType="multipart/form-data"
            className="mt-2 space-y-3"
            submitLabel={t.agent.saveChecklist}
            variant="secondary"
          >
            <input type="hidden" name="shipmentId" value={v.id} />
            {v.items.map((i) => (
              <fieldset
                key={i.id}
                className="space-y-1 border-t border-ink-100 pt-2"
                data-testid="openbox-item"
              >
                <input type="hidden" name="itemId" value={i.id} />
                <legend className="text-sm font-medium">
                  {i.name} × {i.quantity}
                </legend>
                <div className="flex gap-4 text-sm">
                  <label>
                    <input
                      type="radio"
                      name={`result.${i.id}`}
                      value="ok"
                      defaultChecked={i.openBoxResult !== 'rejected'}
                    />{' '}
                    {t.agent.itemOk}
                  </label>
                  <label>
                    <input
                      type="radio"
                      name={`result.${i.id}`}
                      value="rejected"
                      defaultChecked={i.openBoxResult === 'rejected'}
                    />{' '}
                    {t.agent.itemRejected}
                  </label>
                </div>
                <Field
                  name={`reason.${i.id}`}
                  id={`reason-${i.id}`}
                  label={t.agent.rejectReason}
                  defaultValue={i.rejectReason}
                />
                <label className="block text-sm">
                  {t.agent.rejectPhoto}
                  <input
                    type="file"
                    name={`photo.${i.id}`}
                    accept="image/*"
                    capture="environment"
                    className="mt-1 block"
                  />
                </label>
              </fieldset>
            ))}
          </AdminForm>
        </Card>
      )}

      {out && (
        <Card>
          <CardTitle>{t.agent.complete}</CardTitle>
          <p className="text-xs text-ink-500">{t.agent.otpHint}</p>
          <AdminForm
            action={completeDeliveryAction}
            encType="multipart/form-data"
            className="mt-2 space-y-3"
            submitLabel={t.agent.complete}
          >
            <input type="hidden" name="shipmentId" value={v.id} />
            <Field name="otp" id="otp" label={t.agent.otp} required placeholder="••••••" />
            <QrScanButton target="otp" messages={t.agent.scan} />
            <label className="block text-sm">
              {t.agent.photo}
              <input
                type="file"
                name="photos"
                accept="image/*"
                capture="environment"
                className="mt-1 block"
              />
            </label>
            <GpsFields />
          </AdminForm>
          {v.otpSendsLeft != null &&
            (v.otpSendsLeft > 0 ? (
              <AdminForm
                action={resendOtpAction}
                className="mt-3"
                variant="secondary"
                submitLabel={`${t.agent.resend} (${format(t.agent.sendsLeft, { n: v.otpSendsLeft })})`}
              >
                <input type="hidden" name="shipmentId" value={v.id} />
              </AdminForm>
            ) : (
              <p className="mt-3 text-sm text-ink-500">{t.agent.noResendsLeft}</p>
            ))}
        </Card>
      )}

      {out && (
        <Card>
          <CardTitle>{t.agent.fail}</CardTitle>
          <AdminForm
            action={failDeliveryAction}
            encType="multipart/form-data"
            className="mt-2 space-y-3"
            variant="danger"
            submitLabel={t.agent.fail}
          >
            <input type="hidden" name="shipmentId" value={v.id} />
            <Select
              name="reason"
              label={t.agent.failReason}
              options={FAIL_REASONS.map((r) => ({
                value: t.agent.failReasons[r],
                label: t.agent.failReasons[r],
              }))}
            />
            <Field name="detail" id="fail-detail" label={t.fulfilment.reason} />
            <label className="block text-sm">
              {t.agent.photo}
              <input
                type="file"
                name="photos"
                accept="image/*"
                capture="environment"
                className="mt-1 block"
              />
            </label>
            <GpsFields />
          </AdminForm>
        </Card>
      )}
    </div>
  );
}
