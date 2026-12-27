import type { OpenState, PublicStore } from '@gk/core';
import { format, t } from '@/lib/i18n';

const S = t.stores;

/** "Open now · Closes at 17:00" pill. */
export function OpenPill({ open }: { open: OpenState }) {
  const sub = open.open
    ? format(S.closesAt, { time: open.until ?? '' })
    : open.until
      ? format(S.opensAt, { time: open.until })
      : open.nextDay
        ? format(S.opensDay, { day: S.days[open.nextDay] })
        : null;
  return (
    <span
      data-testid="open-state"
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold ${
        open.open
          ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
          : 'bg-ink-100 text-ink-700'
      }`}
    >
      <span
        aria-hidden
        className={`size-2 rounded-full ${open.open ? 'animate-pulse bg-emerald-500' : 'bg-ink-500'}`}
      />
      {open.open ? S.openNow : S.closed}
      {sub ? <span className="font-normal">· {sub}</span> : null}
    </span>
  );
}

export const directionsUrl = (s: PublicStore) =>
  s.lat !== null && s.lng !== null
    ? `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`
    : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
        `${s.name}, ${s.addressLine}, ${s.city} ${s.pincode}`,
      )}`;

/** OpenStreetMap embed (no key, no tracking cookies); null without coordinates. */
export function osmEmbed(s: PublicStore): { src: string; link: string } | null {
  if (s.lat === null || s.lng === null) return null;
  const d = 0.008;
  const bbox = [s.lng - d, s.lat - d / 1.6, s.lng + d, s.lat + d / 1.6]
    .map((n) => n.toFixed(5))
    .join(',');
  return {
    src: `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${s.lat},${s.lng}`,
    link: `https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lng}#map=16/${s.lat}/${s.lng}`,
  };
}

/** Opening hours table; today's row stands out. */
export function HoursTable({ store, today }: { store: PublicStore; today: string }) {
  return (
    <table className="w-full text-sm" data-testid="store-hours">
      <tbody>
        {store.hours.map((h) => (
          <tr
            key={h.day}
            className={`border-b border-ink-300/30 last:border-0 ${h.day === today ? 'font-bold text-ink-900' : 'text-ink-700'}`}
          >
            <th scope="row" className="py-2 text-left font-medium">
              {S.days[h.day]}
              {h.day === today ? (
                <span className="ml-2 rounded-full bg-brand-100 px-2 py-0.5 text-xs text-brand-800">
                  {S.today}
                </span>
              ) : null}
            </th>
            <td className="py-2 text-right tabular-nums">
              {h.ranges.length ? h.ranges.map(([a, b]) => `${a}–${b}`).join(', ') : S.closedDay}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
