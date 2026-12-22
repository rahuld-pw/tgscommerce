import Link from 'next/link';
import type { Route } from 'next';
import { categoryLook } from '@/lib/category-look';
import { format, t } from '@/lib/i18n';
import type { MenuCategory } from '@/server/categories';
import { ChevronDownIcon, SchoolIcon } from '../icons';

/** Wide screens: top-level categories under the header, sub-categories in a hover/focus panel. */
export function CategoryBar({ categories }: { categories: MenuCategory[] }) {
  return (
    <nav
      aria-label={t.nav.categories}
      data-category-bar=""
      className="hidden border-t border-ink-300/50 lg:block"
    >
      <ul className="mx-auto flex max-w-6xl items-center gap-1 px-4" data-testid="category-bar">
        {categories.map((c) => (
          <li key={c.slug} className="group relative">
            <Link
              href={`/c/${c.slug}` as Route}
              className="inline-flex h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-ink-700 transition-colors group-hover:text-brand-700 hover:text-brand-700"
            >
              <span aria-hidden="true">{categoryLook(c.slug).emoji}</span>
              {c.name}
              {c.children.length > 0 && (
                <ChevronDownIcon className="size-3.5 opacity-60 transition-transform group-hover:rotate-180" />
              )}
            </Link>
            <span
              aria-hidden="true"
              className="absolute inset-x-3 bottom-0 h-0.5 origin-left scale-x-0 rounded-full bg-brand-500 transition-transform group-hover:scale-x-100"
            />
            {c.children.length > 0 && (
              <div className="invisible absolute top-full left-0 z-50 w-64 translate-y-1 pt-1 opacity-0 transition-[opacity,transform,visibility] duration-150 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100">
                <ul className="overflow-hidden rounded-2xl border border-ink-300/60 bg-white p-2 shadow-lift">
                  {c.children.map((x) => (
                    <li key={x.slug}>
                      <Link
                        href={`/c/${x.slug}` as Route}
                        className="block rounded-xl px-3 py-2 text-sm text-ink-700 hover:bg-brand-50 hover:text-brand-700"
                      >
                        {x.name}
                      </Link>
                    </li>
                  ))}
                  <li className="mt-1 border-t border-ink-100 pt-1">
                    <Link
                      href={`/c/${c.slug}` as Route}
                      className="block rounded-xl px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"
                    >
                      {format(t.nav.viewAll, { name: c.name })} →
                    </Link>
                  </li>
                </ul>
              </div>
            )}
          </li>
        ))}
        <li className="ml-auto">
          <Link
            href="/booklists"
            className="mr-1.5 inline-flex h-8 items-center gap-1.5 rounded-full bg-brand-50 px-3 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-100"
          >
            {t.growth.booklists.shopTitle}
          </Link>
          <Link
            href="/schools"
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent-50 px-3 text-sm font-semibold text-accent-700 transition-colors hover:bg-accent-100"
          >
            <SchoolIcon className="size-4" />
            {t.nav.schoolKits}
          </Link>
        </li>
      </ul>
    </nav>
  );
}
