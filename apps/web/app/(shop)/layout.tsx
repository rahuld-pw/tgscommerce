import { ViewTransition, type ReactNode } from 'react';

/** Shop pages cross-fade on navigation; product pictures morph from card to page (D-187). */
export default function ShopLayout({ children }: { children: ReactNode }) {
  return <ViewTransition>{children}</ViewTransition>;
}
