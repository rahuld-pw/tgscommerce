import { Badge } from '@gk/ui';
import { t } from '@/lib/i18n';
import { type InvStatus, statusTone } from '@/lib/inventory-format';

export function StatusBadge({ status }: { status: InvStatus }) {
  return (
    <Badge tone={statusTone(status)} data-testid="status-badge">
      {t.inventory.status[status]}
    </Badge>
  );
}
