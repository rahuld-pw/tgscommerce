import type { ReactNode } from 'react';
import { PageFade } from '@/components/fx/page-fade';

/** Shop pages cross-fade on navigation; product pictures morph from card to page (D-187). */
export default function ShopLayout({ children }: { children: ReactNode }) {
  return <PageFade>{children}</PageFade>;
}
