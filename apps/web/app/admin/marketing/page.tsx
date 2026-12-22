import Link from 'next/link';
import type { Route } from 'next';
import { adminHeroSlides, adminPopups, adminSponsoredProducts, marketingOptions } from '@gk/core';
import { Badge, buttonVariants, Card, CardTitle } from '@gk/ui';
import { istText } from '@/lib/pricing-format';
import { deleteMarketingAction, saveSponsoredAction } from '@/app/admin/marketing-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Select } from '@/components/admin/fields';
import { marketingState } from '@/components/marketing/admin-fields';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { storage } from '@/server/services';

const window = (r: { startsAt: Date | null; endsAt: Date | null }) =>
  r.startsAt || r.endsAt
    ? `${r.startsAt ? istText(r.startsAt) : '…'} → ${r.endsAt ? istText(r.endsAt) : '∞'}`
    : '—';

export default async function MarketingPage() {
  const { ctx } = await pageAdmin();
  const [slides, sponsored, popups, options] = await Promise.all([
    adminHeroSlides(ctx),
    adminSponsoredProducts(ctx),
    adminPopups(ctx),
    marketingOptions(ctx),
  ]);
  const m = t.marketing;
  const now = new Date();
  const s = storage();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{m.title}</h1>
        <p className="text-sm text-ink-500">{m.intro}</p>
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>{m.slides}</CardTitle>
            <p className="text-sm text-ink-500">{m.slidesHint}</p>
          </div>
          <Link href="/admin/marketing/slides/new" className={buttonVariants({ size: 'sm' })}>
            {m.newSlide}
          </Link>
        </div>
        {slides.length === 0 ? (
          <p className="text-sm text-ink-500">{m.none}</p>
        ) : (
          <table className="w-full text-sm" data-testid="slide-table">
            <thead>
              <tr>
                <th>{m.field.title}</th>
                <th>{m.field.link}</th>
                <th>{m.field.sort}</th>
                <th>{m.field.startsAt}</th>
                <th>{t.admin.status}</th>
              </tr>
            </thead>
            <tbody>
              {slides.map((r) => {
                const base = marketingState(r, now);
                // A live slide linked to an offer stays hidden until that offer runs.
                const st =
                  base.tone === 'success' && r.offer && !r.offer.running
                    ? {
                        tone: r.offer.nextStart ? ('info' as const) : ('warning' as const),
                        label: r.offer.nextStart
                          ? format(m.waitsForOffer, { from: istText(r.offer.nextStart) })
                          : m.offerNotRunning,
                      }
                    : base;
                return (
                  <tr key={r.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        {r.imageKey ? (
                          // eslint-disable-next-line @next/next/no-img-element -- admin thumbnail
                          <img
                            src={s.publicUrl(r.imageKey)}
                            alt=""
                            className="size-10 rounded-lg object-cover"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className={`gk-theme-${r.theme} size-10 rounded-lg`}
                          />
                        )}
                        <Link href={`/admin/marketing/slides/${r.id}` as Route}>{r.title}</Link>
                      </div>
                    </td>
                    <td className="font-mono text-xs">{r.link}</td>
                    <td>{r.sort}</td>
                    <td className="whitespace-nowrap">{window(r)}</td>
                    <td>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <Card>
        <CardTitle>{m.sponsored}</CardTitle>
        <p className="mb-3 text-sm text-ink-500">{m.sponsoredHint}</p>
        {sponsored.length > 0 && (
          <table className="mb-4 w-full text-sm" data-testid="sponsored-table">
            <thead>
              <tr>
                <th>{m.field.product}</th>
                <th>{m.field.sponsor}</th>
                <th>{m.field.sort}</th>
                <th>{m.field.startsAt}</th>
                <th>{t.admin.status}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sponsored.map((r) => {
                const st = marketingState(r, now);
                return (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/p/${r.productSlug}` as Route}>{r.productName}</Link>
                    </td>
                    <td>{r.sponsor ?? '—'}</td>
                    <td>{r.sort}</td>
                    <td className="whitespace-nowrap">{window(r)}</td>
                    <td>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </td>
                    <td className="text-right">
                      <AdminForm
                        action={deleteMarketingAction}
                        submitLabel={m.remove}
                        variant="secondary"
                        className="inline-flex"
                      >
                        <input type="hidden" name="kind" value="sponsored" />
                        <input type="hidden" name="id" value={r.id} />
                      </AdminForm>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <AdminForm
          action={saveSponsoredAction}
          submitLabel={m.addSponsored}
          resetOnSuccess
          className="grid items-end gap-3 rounded-2xl border-2 border-dashed border-brand-300/70 bg-brand-50/40 p-3.5 sm:grid-cols-2 lg:grid-cols-[2fr_1.2fr_0.6fr_auto]"
        >
          <Select name="productId" label={m.field.product} options={options.products} />
          <Field name="sponsor" label={m.field.sponsor} />
          <Field name="sort" label={m.field.sort} type="number" defaultValue={0} />
          <input type="hidden" name="active" value="on" />
        </AdminForm>
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>{m.popups}</CardTitle>
            <p className="text-sm text-ink-500">{m.popupsHint}</p>
          </div>
          <Link href="/admin/marketing/popups/new" className={buttonVariants({ size: 'sm' })}>
            {m.newPopup}
          </Link>
        </div>
        {popups.length === 0 ? (
          <p className="text-sm text-ink-500">{m.none}</p>
        ) : (
          <table className="w-full text-sm" data-testid="popup-table">
            <thead>
              <tr>
                <th>{m.field.name}</th>
                <th>{m.field.trigger}</th>
                <th>{m.field.frequency}</th>
                <th>{m.field.audience}</th>
                <th>{m.field.priority}</th>
                <th>{t.admin.status}</th>
              </tr>
            </thead>
            <tbody>
              {popups.map((r) => {
                const st = marketingState(r, now);
                return (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/admin/marketing/popups/${r.id}` as Route}>{r.name}</Link>
                      <p className="text-xs text-ink-500">{r.title}</p>
                    </td>
                    <td>{m.triggers[r.trigger as keyof typeof m.triggers]}</td>
                    <td>{m.frequencies[r.frequency as keyof typeof m.frequencies]}</td>
                    <td>{m.audiences[r.audience as keyof typeof m.audiences]}</td>
                    <td>{r.priority}</td>
                    <td>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
