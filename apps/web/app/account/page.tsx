import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Card, CardTitle } from '@gk/ui';
import { t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';

export const metadata: Metadata = { title: 'Account' };

export default async function AccountPage() {
  const user = await requireUser('/account');
  return (
    <Card className="max-w-xl space-y-3">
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
  );
}
