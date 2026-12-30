import { NavigateIcon, PhoneIcon } from '@/components/icons';
import { telHref } from '@/lib/fulfilment-format';
import { t } from '@/lib/i18n';

/** Big Call and Open in Maps buttons for a drop, easy to hit with a thumb. */
export function ContactButtons({
  phone,
  mapUrl,
  pinned = false,
}: {
  phone: string | null;
  mapUrl: string | null;
  /** The customer saved a map pin: the link goes to the exact spot (D-203). */
  pinned?: boolean;
}) {
  if (!phone && !mapUrl) return null;
  const pill =
    'inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full text-sm font-semibold transition';
  return (
    <div className="flex gap-2">
      {phone && (
        <a
          href={telHref(phone)}
          className={`${pill} bg-success/10 text-success ring-1 ring-success/25 hover:bg-success/15`}
        >
          <PhoneIcon className="size-4" />
          {t.agent.call}
        </a>
      )}
      {mapUrl && (
        <a
          href={mapUrl}
          target="_blank"
          rel="noreferrer"
          className={`${pill} bg-accent-50 text-accent-700 ring-1 ring-accent-500/25 hover:bg-accent-100`}
        >
          <NavigateIcon className="size-4" />
          {pinned ? t.agent.navigatePin : t.agent.navigate}
        </a>
      )}
    </div>
  );
}
