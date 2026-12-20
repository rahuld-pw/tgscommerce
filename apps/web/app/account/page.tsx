import type { Metadata } from 'next';
import Link from 'next/link';
import { getPreferences } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { savePreferencesAction } from '@/app/actions/preferences';
import { AdminForm } from '@/components/admin/admin-form';
import { BellIcon } from '@/components/icons';
import { PushToggle } from '@/components/pwa/push-toggle';
import { t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { webPushPublicKey } from '@/server/services';

export const metadata: Metadata = { title: 'Account' };

export default async function AccountPage() {
  const user = await requireUser('/account');
  const [prefs, publicKey] = await Promise.all([
    getPreferences(db(), user.userId),
    webPushPublicKey(),
  ]);
  const choices = [
    ['whatsapp', t.preferences.whatsapp, prefs.whatsapp],
    ['email', t.preferences.email, prefs.email],
    ['push', t.preferences.push, prefs.push],
    ['marketing', t.preferences.marketing, prefs.marketing],
  ] as const;
  return (
    <div className="max-w-xl space-y-4">
      <Card className="space-y-3">
        <CardTitle>Your account</CardTitle>
        <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
          <dt className="text-ink-500">Name</dt>
          <dd>{user.fullName ?? '—'}</dd>
          <dt className="text-ink-500">Mobile</dt>
          <dd>{user.phone ?? '—'}</dd>
          <dt className="text-ink-500">Email</dt>
          <dd>{user.email ?? '—'}</dd>
          <dt className="text-ink-500">Roles</dt>
          <dd className="flex flex-wrap gap-1">
            <Badge>customer</Badge>
            {user.roles.map((r) => (
              <Badge key={`${r.role}:${r.locationId}`} tone="info">
                {r.role}
              </Badge>
            ))}
          </dd>
        </dl>
        <Link href="/account/orders" className="text-brand-700 text-sm underline">
          {t.nav.orders}
        </Link>
      </Card>
      <Card className="space-y-3" data-testid="device-notifications">
        <CardTitle className="flex items-center gap-2">
          <BellIcon className="size-5 text-brand-600" />
          {t.push.title}
        </CardTitle>
        <p className="text-sm text-ink-700">{t.push.intro}</p>
        <PushToggle publicKey={publicKey} />
      </Card>
      <Card className="space-y-3" data-testid="preferences">
        <CardTitle>{t.preferences.title}</CardTitle>
        <p className="text-sm text-ink-700">{t.preferences.intro}</p>
        <AdminForm
          action={savePreferencesAction}
          className="space-y-2 text-sm"
          submitLabel={t.preferences.save}
        >
          {choices.map(([name, label, checked]) => (
            <label key={name} className="flex items-center gap-2">
              <input type="checkbox" name={name} defaultChecked={checked} />
              {label}
            </label>
          ))}
          {!prefs.hasEmail && <p className="text-ink-500">{t.preferences.emailMissing}</p>}
        </AdminForm>
      </Card>
    </div>
  );
}
