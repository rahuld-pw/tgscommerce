import type { UserRoleView } from '@gk/core';
import { Badge } from '@gk/ui';
import { t } from '@/lib/i18n';

const ROLE_TONE = {
  super_admin: 'danger',
  central_admin: 'brand',
  store_manager: 'info',
  store_staff: 'success',
  delivery_agent: 'warning',
  school_partner: 'neutral',
} as const;

/** A role with its location, coloured by level. */
export function RoleBadge({ r }: { r: UserRoleView }) {
  return (
    <Badge tone={ROLE_TONE[r.role]} className="whitespace-normal">
      {t.users.roleNames[r.role]}
      {r.locationName ? ` · ${r.locationName}` : ''}
      {r.schoolName ? ` · ${r.schoolName}` : ''}
    </Badge>
  );
}
