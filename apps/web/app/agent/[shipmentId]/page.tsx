import { QrScanButton } from '@/components/fulfilment/qr-scan';
import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { agentDrops, shipmentDetail } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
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
import { formatInr } from '@/lib/catalog-format';
import { shipmentTone, telHref } from '@/lib/fulfilment-format';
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
    <div className="space-y-3">
      <Link href={'/agent' as Route} className="text-sm text-brand-700 underline">
        ← {t.agent.back}
      </Link>
      <div className="flex items-baseline justify-between gap-2">
        <h1 className="text-xl font-semibold">{format(t.agent.drop, { no: v.shipmentNo })}</h1>
        <Badge tone={shipmentTone(v.status)} data-testid="drop-status">
          {t.orders.shipmentStatus[v.status]}
        </Badge>
      </div>
      <Card className="space-y-1 text-sm">
        <p className="font-medium">{v.customerName}</p>
        {drop && <p>{drop.addressText}</p>}
        <div className="flex gap-4">
          {v.customerPhone && (
            <a href={telHref(v.customerPhone)} className="text-brand-700 underline">
              {t.agent.call}
            </a>
          )}
          {drop?.mapUrl && (
            <a
              href={drop.mapUrl}
              target="_blank"
              rel="noreferrer"
              className="text-brand-700 underline"
            >
              {t.agent.navigate}
            </a>
          )}
        </div>
        {drop && drop.collectPaise > 0 && (
          <p className="font-medium text-warning">
            {format(t.agent.collect, { amount: formatInr(drop.collectPaise) })}
          </p>
        )}
        <ul className="pt-1">
          {v.items.map((i) => (
            <li key={i.id}>
              {i.name} × {i.quantity}
            </li>
          ))}
        </ul>
      </Card>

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
          {v.otpSendsLeft != null && v.otpSendsLeft > 0 && (
            <AdminForm
              action={resendOtpAction}
              className="mt-3"
              variant="secondary"
              submitLabel={`${t.agent.resend} (${format(t.agent.sendsLeft, { n: v.otpSendsLeft })})`}
            >
              <input type="hidden" name="shipmentId" value={v.id} />
            </AdminForm>
          )}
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
