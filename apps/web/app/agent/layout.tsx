import type { ReactNode } from 'react';
import { requirePanel } from '@/server/auth';

export const dynamic = 'force-dynamic';

export default async function AgentLayout({ children }: { children: ReactNode }) {
  await requirePanel('agent', '/agent');
  return <div className="mx-auto max-w-md">{children}</div>;
}
