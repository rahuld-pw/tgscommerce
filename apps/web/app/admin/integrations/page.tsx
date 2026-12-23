import { notFound } from 'next/navigation';
import { can, listIntegrations } from '@gk/core';
import { Badge } from '@gk/ui';
import { AdminForm } from '@/components/admin/admin-form';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { env } from '@/server/env';
import { customerLogin } from '@/server/services';
import { RAZORPAY_WEBHOOK_EVENTS, razorpayMode } from '@gk/payments';
import {
  saveIntegrationAction,
  testEmailAction,
  testRazorpayAction,
} from '../integrations-actions';

type Listed = Awaited<ReturnType<typeof listIntegrations>>[number];
const rzpMode = (x: Listed) =>
  razorpayMode(x.fields.find((f) => f.key === 'RAZORPAY_KEY_ID')?.value ?? null);

const input = 'w-full rounded-md border border-ink-300 px-3 py-1.5';
const GROUPS = ['messages', 'payments', 'couriers', 'location'] as const;

export default async function IntegrationsPage() {
  const { ctx } = await pageAdmin();
  if (!can(ctx.actor, 'integrations.manage')) notFound();
  const e = env();
  const list = await listIntegrations(ctx, {
    ...process.env,
    CODE_PEPPER: e.CODE_PEPPER,
    SETTINGS_ENCRYPTION_KEY: e.SETTINGS_ENCRYPTION_KEY,
  });
  const appUrl = e.APP_URL.replace(/\/$/, '');
  const login = await customerLogin();
  const ti = t.integrations;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{ti.title}</h1>
      <p className="max-w-3xl text-sm text-ink-700">{ti.intro}</p>
      {GROUPS.map((group) => (
        <section key={group} className="space-y-3">
          <h2 className="text-lg font-medium">{ti.groups[group]}</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {list
              .filter((x) => x.group === group)
              .map((x) => (
                <div
                  key={x.id}
                  className="space-y-3 rounded-md border border-ink-300 p-4 text-sm"
                  data-testid={`integration-${x.id}`}
                >
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {ti.names[x.id]}
                    <Badge tone={x.enabled ? 'success' : 'neutral'}>
                      {x.enabled ? ti.on : ti.off}
                    </Badge>
                    {x.id === 'razorpay' && rzpMode(x) && (
                      <Badge
                        tone={rzpMode(x) === 'live' ? 'warning' : 'info'}
                        data-testid="razorpay-mode"
                      >
                        {rzpMode(x) === 'live' ? ti.modeLive : ti.modeTest}
                      </Badge>
                    )}
                  </p>
                  <p className="text-ink-700">{ti.help[x.id].replaceAll('{url}', appUrl)}</p>
                  {x.id === 'msg91' && e.CUSTOMER_LOGIN !== 'email' && (
                    <p
                      className={`rounded-md px-3 py-2 ${login === 'email' ? 'bg-amber-50 text-amber-900' : 'bg-green-50 text-emerald-700'}`}
                      data-testid="phone-login-state"
                    >
                      {login === 'email' ? ti.phoneLoginOff : ti.phoneLoginOn}
                    </p>
                  )}
                  {x.updatedAt && (
                    <p className="text-xs text-ink-500">
                      {format(ti.updated, {
                        date: x.updatedAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
                      })}
                    </p>
                  )}
                  <AdminForm
                    action={saveIntegrationAction}
                    className="space-y-2"
                    submitLabel={t.admin.save}
                  >
                    <input type="hidden" name="id" value={x.id} />
                    {x.fields.map((f) => (
                      <label key={f.key} className="block">
                        <span className="text-ink-700">
                          {ti.fields[f.key as keyof typeof ti.fields] ?? f.key}
                          {!f.required && ` (${ti.optional})`}
                        </span>
                        <input
                          name={f.key}
                          type={f.secret ? 'password' : f.kind === 'number' ? 'text' : f.kind}
                          inputMode={f.kind === 'number' ? 'numeric' : undefined}
                          autoComplete={f.secret ? 'new-password' : 'off'}
                          defaultValue={f.secret ? '' : (f.value ?? f.placeholder ?? '')}
                          placeholder={f.secret && f.saved ? '••••••••' : undefined}
                          className={input}
                        />
                        {f.secret && f.saved && (
                          <span className="text-xs text-ink-500">{ti.savedSecret}</span>
                        )}
                        {f.inEnv && <span className="block text-xs text-ink-500">{ti.inEnv}</span>}
                      </label>
                    ))}
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="enabled" defaultChecked={x.enabled} />
                      {ti.enabled}
                    </label>
                  </AdminForm>
                  {x.id === 'razorpay' && (
                    <>
                      {rzpMode(x) === 'live' && !appUrl.startsWith('https://') && (
                        <p className="rounded-md bg-danger/10 px-3 py-2 text-danger">
                          {ti.liveNotHttps}
                        </p>
                      )}
                      <div
                        className="space-y-2 rounded-md bg-ink-100 p-3"
                        data-testid="razorpay-webhook"
                      >
                        <p className="font-medium">{ti.webhookTitle}</p>
                        <p className="text-ink-700">{ti.webhookSteps}</p>
                        <p className="text-xs font-semibold text-ink-500">{ti.webhookUrl}</p>
                        <code className="block rounded bg-white px-2 py-1.5 text-xs break-all select-all">
                          {appUrl}/api/v1/webhooks/razorpay
                        </code>
                        <p className="text-xs font-semibold text-ink-500">{ti.webhookEvents}</p>
                        <ul className="flex flex-wrap gap-1.5">
                          {RAZORPAY_WEBHOOK_EVENTS.map((ev) => (
                            <li key={ev}>
                              <code className="rounded bg-white px-2 py-0.5 text-xs">{ev}</code>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <AdminForm
                        action={testRazorpayAction}
                        submitLabel={ti.testRazorpay}
                        variant="secondary"
                      >
                        {null}
                      </AdminForm>
                    </>
                  )}
                  {x.id === 'smtp' && (
                    <AdminForm
                      action={testEmailAction}
                      submitLabel={ti.testEmail}
                      variant="secondary"
                    >
                      {null}
                    </AdminForm>
                  )}
                </div>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
