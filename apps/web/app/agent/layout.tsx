import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { requirePanel } from '@/server/auth';

/** Private area: never indexed (D-137). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const dynamic = 'force-dynamic';

export default async function AgentLayout({ children }: { children: ReactNode }) {
  await requirePanel('agent', '/agent');
  return <div className="mx-auto max-w-md">{children}</div>;
}
