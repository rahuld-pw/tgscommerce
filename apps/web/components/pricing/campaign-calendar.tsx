import { addIstDays, campaignCalendar, type OfferTier } from '@gk/pricing';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';

const TONES = ['bg-brand-100', 'bg-success/20', 'bg-info/20', 'bg-warning/20', 'bg-ink-200'];

export function tierText(tier: OfferTier): string {
  const v =
    tier.discountType === 'percent' ? `${tier.value / 100}%` : `${formatInr(tier.value)} / unit`;
  return tier.maxDiscountPaise !== null ? `${v} (max ${formatInr(tier.maxDiscountPaise)})` : v;
}

/** Month grids from the first tier's month, up to `months` months (IST days). */
export function CampaignCalendar({
  tiers,
  fromIstDate,
  months = 4,
}: {
  tiers: OfferTier[];
  fromIstDate: string;
  months?: number;
}) {
  const first = `${fromIstDate.slice(0, 7)}-01`;
  const grids: { month: string; start: string; days: number }[] = [];
  let cursor = first;
  for (let m = 0; m < months; m++) {
    const [y, mo] = cursor.split('-').map(Number) as [number, number];
    const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    grids.push({ month: cursor, start: cursor, days });
    cursor = addIstDays(cursor, days);
  }
  const tone = new Map(tiers.map((tr, i) => [tr.id, TONES[i % TONES.length]!]));
  return (
    <div className="space-y-3" data-testid="campaign-calendar">
      <p className="text-xs text-ink-500">{t.pricing.admin.calendarHint}</p>
      <ul className="flex flex-wrap gap-3 text-xs">
        {tiers.map((tr) => (
          <li key={tr.id} className="flex items-center gap-1">
            <span className={`inline-block h-3 w-3 rounded ${tone.get(tr.id)}`} />
            {tr.label ?? tierText(tr)}
          </li>
        ))}
      </ul>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {grids.map((g) => {
          const days = campaignCalendar(tiers, g.start, g.days);
          const lead = (new Date(`${g.start}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday first
          const title = new Intl.DateTimeFormat('en-IN', {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          }).format(new Date(`${g.start}T00:00:00Z`));
          return (
            <div key={g.month}>
              <p className="mb-1 text-sm font-medium">{title}</p>
              <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
                {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
                  <span key={i} className="text-ink-500">
                    {d}
                  </span>
                ))}
                {Array.from({ length: lead }, (_, i) => (
                  <span key={`l${i}`} />
                ))}
                {days.map((d) => {
                  const tr = tiers.find((x) => x.id === d.tierId);
                  return (
                    <span
                      key={d.date}
                      title={`${d.date}: ${tr ? (tr.label ?? tierText(tr)) : t.pricing.admin.noTier}`}
                      data-date={d.date}
                      data-tier={d.tierId ?? ''}
                      className={`rounded py-1 ${d.tierId ? tone.get(d.tierId) : ''}`}
                    >
                      {Number(d.date.slice(8))}
                      {d.changes ? '◆' : ''}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
