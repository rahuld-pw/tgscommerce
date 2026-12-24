import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { booklistDetail, booklistShare, childLabel, listChildren } from '@gk/core';
import { SharedListBanner } from '@/components/growth/shared-list-banner';
import { gradeLabel } from '@gk/validators';
import { BooklistPicker } from '@/components/growth/booklist-picker';
import { format, t } from '@/lib/i18n';
import { currentUser } from '@/server/auth';
import { siteBrand } from '@/server/brand';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { currentLocation } from '@/server/location';
import { storage } from '@/server/services';
import { classesReady } from '@/server/classes';

const B = t.growth.booklists;
const UUID = /^[0-9a-f-]{36}$/i;

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: PageProps<'/booklists/[id]'>): Promise<Metadata> {
  await classesReady();
  const { id } = await params;
  if (!UUID.test(id)) return {};
  const b = await booklistDetail(db(), id);
  if (!b) return {};
  const title = `${b.title} · ${b.schoolName}`;
  const description = `${format(B.forClass, { grade: gradeLabel(b.grade) })} ${b.academicYear}: ${format(B.itemsCount, { n: b.lines.length })}.`;
  return {
    title,
    description,
    alternates: { canonical: `/booklists/${id}` },
    openGraph: { title, description, type: 'website' },
  };
}

export default async function BooklistPage({ params, searchParams }: PageProps<'/booklists/[id]'>) {
  const { id } = await params;
  const shared = (await searchParams).shared === '1';
  if (!UUID.test(id)) notFound();
  const [loc, user, brand] = await Promise.all([currentLocation(), currentUser(), siteBrand()]);
  const b = await booklistDetail(db(), id, { pincode: loc?.pincode ?? null });
  if (!b) notFound();
  const kids = user ? await listChildren(db(), user.userId) : [];
  const s = storage();
  // A short link; signed-in parents' links carry their invite code (D-131, D-169).
  const share = await booklistShare(db(), b.id, {
    appUrl: env().APP_URL,
    shop: brand.name,
    userId: user?.userId ?? null,
  });
  const until = b.earlyBirdUntil
    ? new Date(b.earlyBirdUntil).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'short',
      })
    : null;
  return (
    <div className="space-y-6">
      <nav className="text-sm text-ink-500" aria-label="Breadcrumb">
        <Link href={'/booklists' as Route} className="hover:text-brand-700">
          {B.fromSchool}
        </Link>{' '}
        /{' '}
        <Link href={`/schools/${b.schoolSlug}` as Route} className="hover:text-brand-700">
          {b.schoolName}
        </Link>
      </nav>
      <header className="flex flex-wrap items-end justify-between gap-4 rounded-3xl bg-gradient-to-br from-brand-50 via-white to-amber-50 p-6 ring-1 ring-brand-100">
        <div>
          <p className="text-sm font-medium text-brand-700">
            {b.schoolName} · {b.academicYear}
          </p>
          <h1 className="font-display text-3xl font-bold">{b.title}</h1>
          <p className="mt-1 text-ink-500">{format(B.forClass, { grade: gradeLabel(b.grade) })}</p>
          {b.notes && <p className="mt-3 max-w-2xl text-sm text-ink-700">{b.notes}</p>}
        </div>
        {b.earlyBirdBp && until && (
          <span className="rounded-2xl bg-amber-400 px-4 py-2 text-sm font-bold text-amber-950 shadow-sm">
            {format(B.earlyBird, { pct: b.earlyBirdBp / 100, date: until })}
          </span>
        )}
      </header>
      {shared && (
        <SharedListBanner
          booklistId={b.id}
          hasLocation={!!loc}
          requiredCount={b.lines.filter((l) => !l.optional).length}
        />
      )}
      <BooklistPicker
        booklistId={b.id}
        preorderOpen={b.preorderOpen}
        signedIn={!!user}
        hasLocation={!!loc}
        personalised={b.lines.some((l) => l.personalised)}
        children={kids.map((k) => ({ id: k.id, label: childLabel(k) }))}
        shareText={share.text}
        shareUrl={share.url}
        lines={b.lines.map((l) => ({
          skuId: l.skuId,
          name: l.productName,
          title: l.title,
          slug: l.productSlug,
          isKit: l.isKit,
          imageUrl: l.imageKey ? s.publicUrl(l.imageKey) : null,
          quantity: l.quantity,
          optional: l.optional,
          note: l.note,
          pricePaise: l.pricePaise,
          mrpPaise: l.mrpPaise,
          offerLabel: l.offerLabel,
          available: l.available,
        }))}
      />
    </div>
  );
}
