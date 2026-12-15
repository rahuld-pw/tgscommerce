import type { AvailabilityBadge as Badge } from '@gk/core';
import { Badge as UiBadge } from '@gk/ui';
import { badgeText } from '@/lib/catalog-format';

export function AvailabilityBadge({ badge }: { badge: Badge | null }) {
  if (!badge) return null;
  return (
    <UiBadge
      tone={badge.kind === 'pickup' ? 'success' : 'info'}
      data-testid="availability-badge"
      title={badge.kind === 'pickup' ? badge.locationName : undefined}
    >
      {badgeText(badge)}
    </UiBadge>
  );
}
