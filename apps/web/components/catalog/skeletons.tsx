import { t } from '@/lib/i18n';

/** Grey shimmering stand-ins while a page streams in (D-187). */
export function CardSkeleton() {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-ink-300/50 bg-white p-2.5">
      <div className="gk-skel aspect-square w-full" />
      <div className="gk-skel h-3 w-1/3" />
      <div className="gk-skel h-4 w-4/5" />
      <div className="gk-skel h-4 w-2/5" />
      <div className="gk-skel mt-2 h-9 w-full" />
    </div>
  );
}

export function GridSkeleton({ count = 8, filters = true }: { count?: number; filters?: boolean }) {
  return (
    <div role="status" aria-busy="true" className="space-y-6" data-testid="skeleton">
      <span className="sr-only">{t.common.loading}</span>
      <div className="space-y-2">
        <div className="gk-skel h-8 w-56" />
        <div className="gk-skel h-4 w-80 max-w-full" />
      </div>
      <div className={filters ? 'grid gap-6 lg:grid-cols-[15rem_1fr]' : ''}>
        {filters && (
          <div className="hidden space-y-3 lg:block">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="gk-skel h-9 w-full" />
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          {Array.from({ length: count }, (_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function ProductSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-8" data-testid="skeleton">
      <span className="sr-only">{t.common.loading}</span>
      <div className="gk-skel h-4 w-40" />
      <div className="grid gap-8 md:grid-cols-2">
        <div className="gk-skel aspect-square w-full rounded-3xl" />
        <div className="space-y-4 rounded-3xl bg-white p-6 ring-1 ring-ink-300/50">
          <div className="gk-skel h-3 w-24" />
          <div className="gk-skel h-8 w-4/5" />
          <div className="gk-skel h-5 w-32" />
          <div className="gk-skel h-10 w-40" />
          <div className="flex gap-2">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="gk-skel h-10 w-14" />
            ))}
          </div>
          <div className="gk-skel h-12 w-full" />
        </div>
      </div>
    </div>
  );
}
