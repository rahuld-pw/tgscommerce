import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getPreferences } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { savePreferencesAction } from '@/app/actions/preferences';
import { ACCOUNT_ICONS } from '@/components/account/account-icons';
import { AdminForm } from '@/components/admin/admin-form';
import { BellIcon, ChevronRightIcon, UserIcon } from '@/components/icons';
import { PushToggle } from '@/components/pwa/push-toggle';
import { t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { webPushPublicKey } from '@/server/services';

export const metadata: Metadata = { title: t.nav.account };

const A = t.account;
const G = t.growth;

const SHORTCUTS = [
  {
    href: '/account/orders',
    label: t.nav.orders,
    hint: A.shortcuts.orders,
    icon: 'orders',
    tone: 'from-brand-500 to-brand-700',
  },
  {
    href: '/account/rewards',
    label: G.rewards.title,
    hint: A.shortcuts.rewards,
    icon: 'rewards',
    tone: 'from-amber-400 to-rose-500',
  },
  {
    href: '/account/children',
    label: G.children.title,
    hint: A.shortcuts.children,
    icon: 'children',
    tone: 'from-accent-500 to-accent-700',
  },
  {
    href: '/account/preorders',
    label: G.preorders.title,
    hint: A.shortcuts.preorders,
    icon: 'preorders',
    tone: 'from-emerald-500 to-emerald-700',
  },
] as const;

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
  const details = [
    [A.name, user.fullName],
    [A.mobile, user.phone],
    [A.email, user.email],
  ] as const;
  return (
    <div className="space-y-5">
      <ul className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {SHORTCUTS.map((s) => {
          const Icon = ACCOUNT_ICONS[s.icon];
          return (
            <li key={s.href}>
              <Link
                href={s.href as Route}
                className="group flex h-full flex-col gap-3 rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-300/60 transition hover:-translate-y-0.5 hover:ring-brand-300"
              >
                <span
                  className={`grid size-11 place-items-center rounded-2xl bg-gradient-to-br ${s.tone} text-white shadow-sm`}
                >
                  <Icon className="size-5" />
                </span>
                <span>
                  <span className="flex items-center justify-between gap-2 font-semibold text-ink-900">
                    {s.label}
                    <ChevronRightIcon className="size-4 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-brand-600" />
                  </span>
                  <span className="mt-0.5 block text-xs text-ink-500">{s.hint}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="space-y-4" data-testid="account-details">
          <CardTitle className="flex items-center gap-2">
            <UserIcon className="size-5 text-brand-600" />
            {A.details}
          </CardTitle>
          <dl className="divide-y divide-ink-100 rounded-2xl bg-canvas text-sm ring-1 ring-ink-300/50">
            {details.map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-4 px-4 py-3">
                <dt className="text-ink-500">{label}</dt>
                <dd
                  className={`min-w-0 truncate text-right font-medium ${value ? 'text-ink-900' : 'text-ink-500'}`}
                >
                  {value ?? A.notSet}
                </dd>
              </div>
            ))}
            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <dt className="text-ink-500">{A.roles}</dt>
              <dd className="flex flex-wrap justify-end gap-1">
                <Badge>{A.customer}</Badge>
                {user.roles.map((r) => (
                  <Badge key={`${r.role}:${r.locationId}`} tone="info">
                    {r.role}
                  </Badge>
                ))}
              </dd>
            </div>
          </dl>
        </Card>

        <Card className="space-y-3" data-testid="device-notifications">
          <CardTitle className="flex items-center gap-2">
            <BellIcon className="size-5 text-brand-600" />
            {t.push.title}
          </CardTitle>
          <p className="text-sm text-ink-700">{t.push.intro}</p>
          <PushToggle publicKey={publicKey} />
        </Card>
      </div>

      <Card className="space-y-3" data-testid="preferences">
        <CardTitle>{t.preferences.title}</CardTitle>
        <p className="text-sm text-ink-700">{t.preferences.intro}</p>
        <AdminForm
          action={savePreferencesAction}
          className="space-y-3 text-sm"
          submitLabel={t.preferences.save}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {choices.map(([name, label, checked]) => (
              <label
                key={name}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-canvas px-4 py-3 ring-1 ring-ink-300/50 has-[:checked]:bg-brand-50 has-[:checked]:ring-brand-200"
              >
                <span className="font-medium text-ink-900">{label}</span>
                <input
                  type="checkbox"
                  name={name}
                  defaultChecked={checked}
                  className="h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-ink-300 bg-[radial-gradient(circle,white_9px,transparent_10px)] bg-[length:24px_24px] bg-left bg-no-repeat transition-all checked:bg-brand-600 checked:bg-right focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:outline-none"
                />
              </label>
            ))}
          </div>
          {!prefs.hasEmail && <p className="text-ink-500">{t.preferences.emailMissing}</p>}
        </AdminForm>
      </Card>
    </div>
  );
}
