import type { ListShareLink } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { gradeLabel } from '@gk/validators';
import { format, t } from '@/lib/i18n';
import { ShareButtons } from './share-buttons';

const B = t.growth.booklists;

/** Published class lists with WhatsApp share buttons and open counts (D-169). */
export function ShareListsCard({ links }: { links: ListShareLink[] }) {
  return (
    <Card className="space-y-3" data-testid="share-lists">
      <CardTitle>{B.shareTitle}</CardTitle>
      <p className="text-sm text-ink-500">{B.shareIntro}</p>
      {links.length === 0 ? (
        <p className="text-sm text-ink-500">{B.shareNone}</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {links.map((l) => (
            <li
              key={l.booklistId}
              className="flex flex-wrap items-center justify-between gap-3 py-2"
              data-testid="share-list-row"
            >
              <div className="min-w-0">
                <p className="font-medium">{l.title}</p>
                <p className="text-xs text-ink-500">
                  {gradeLabel(l.grade)} · {l.academicYear} · {format(B.opens, { n: l.opens })}
                </p>
              </div>
              <ShareButtons text={l.text} url={l.url} compact />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
