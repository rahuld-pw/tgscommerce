import { Card, CardTitle } from '@gk/ui';
import { t } from '@/lib/i18n';

export default function AgentHome() {
  return (
    <Card>
      <CardTitle>{t.agent.dashboard}</CardTitle>
      <p className="mt-2 text-sm text-ink-700">
        No drops assigned. The delivery flow (OTP, open-box, proof of delivery) arrives in Phase 6.
      </p>
    </Card>
  );
}
