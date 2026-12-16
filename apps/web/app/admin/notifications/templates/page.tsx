import { listTemplates, TEMPLATE_VARIABLES } from '@gk/core';
import { Badge } from '@gk/ui';
import { AdminForm } from '@/components/admin/admin-form';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { saveTemplateAction } from '../../notify-actions';
import { NotifyTabs } from '../tabs';

const input = 'w-full rounded-md border border-ink-300 px-3 py-1.5';

export default async function TemplatesPage() {
  const { ctx } = await pageAdmin();
  const templates = await listTemplates(ctx);
  const keys = [...new Set(templates.map((x) => x.key))];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.notify.title}</h1>
      <NotifyTabs current="templates" />
      <p className="text-sm text-ink-700">
        {format(t.notify.variables, { vars: TEMPLATE_VARIABLES.map((v) => `{{${v}}}`).join(', ') })}{' '}
        {t.notify.smsNote}
      </p>
      {keys.map((key) => (
        <section key={key} className="space-y-2" data-testid={`template-${key}`}>
          <h2 className="font-mono text-lg font-medium">{key}</h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {templates
              .filter((x) => x.key === key)
              .map((x) => (
                <div key={x.id} className="rounded-md border border-ink-300 p-3 text-sm">
                  <p className="mb-2 flex items-center gap-2 font-medium">
                    {t.notify.channel[x.channel as keyof typeof t.notify.channel] ?? x.channel} ·{' '}
                    {x.locale}
                    {!x.active && <Badge>{t.admin.deactivate}</Badge>}
                    {x.marketing && <Badge tone="info">{t.notify.marketing}</Badge>}
                  </p>
                  <AdminForm
                    action={saveTemplateAction}
                    className="space-y-2"
                    submitLabel={t.admin.save}
                  >
                    <input type="hidden" name="id" value={x.id} />
                    {x.channel !== 'sms' && x.channel !== 'whatsapp' && (
                      <label className="block">
                        <span className="text-ink-700">{t.notify.subject}</span>
                        <input name="subject" defaultValue={x.subject ?? ''} className={input} />
                      </label>
                    )}
                    <label className="block">
                      <span className="text-ink-700">{t.notify.body}</span>
                      <textarea
                        name="body"
                        required
                        rows={3}
                        defaultValue={x.body}
                        className={input}
                      />
                    </label>
                    {(x.channel === 'sms' || x.channel === 'whatsapp') && (
                      <label className="block">
                        <span className="text-ink-700">{t.notify.providerTemplateId}</span>
                        <input
                          name="providerTemplateId"
                          defaultValue={x.providerTemplateId ?? ''}
                          className={input}
                        />
                      </label>
                    )}
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="active" defaultChecked={x.active} />
                      {t.notify.active}
                    </label>
                  </AdminForm>
                </div>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
