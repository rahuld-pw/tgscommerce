import Link from 'next/link';
import { t } from '@/lib/i18n';

export function NotifyTabs({ current }: { current: 'outbox' | 'templates' }) {
  const tabs = [
    ['outbox', '/admin/notifications', t.notify.outbox],
    ['templates', '/admin/notifications/templates', t.notify.templates],
  ] as const;
  return (
    <nav className="flex gap-2" aria-label={t.notify.title}>
      {tabs.map(([k, href, label]) => (
        <Link
          key={k}
          href={href}
          aria-current={k === current ? 'page' : undefined}
          className={`rounded-full border px-3 py-1 text-sm ${
            k === current ? 'border-brand-700 bg-brand-50 text-brand-700' : 'border-ink-300'
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
