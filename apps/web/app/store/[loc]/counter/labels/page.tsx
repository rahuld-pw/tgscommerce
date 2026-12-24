import Link from 'next/link';
import { canAtLocation, counterLookup } from '@gk/core';
import { Input } from '@gk/ui';
import { setBarcodeAction } from '@/app/actions/counter';
import { AdminForm } from '@/components/admin/admin-form';
import { type LabelItem, LabelSheet } from '@/components/counter/label-sheet';
import { PrintButton } from '@/components/panel/print-button';
import { code128Svg } from '@/lib/code128';
import { format, t } from '@/lib/i18n';
import { orNotFound, pageStore } from '@/server/admin-page';

const C = t.counter;

/** Printable barcode labels; managers set the printed barcode of an item (D-173). */
export default async function LabelsPage({
  params,
  searchParams,
}: PageProps<'/store/[loc]/counter/labels'>) {
  const { loc } = await params;
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 80) : '';
  const { ctx } = await pageStore();
  const found = q ? await orNotFound(counterLookup(ctx, loc, q)) : [];
  const manager = canAtLocation(ctx.actor, loc, 'manager');
  const items: LabelItem[] = found.map((i) => {
    const code = i.barcode ?? i.skuCode;
    return {
      skuId: i.skuId,
      name: i.productName,
      title: i.title,
      pricePaise: i.pricePaise,
      code,
      svg: code128Svg(code),
    };
  });
  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <Link href={`/store/${loc}/counter`} className="text-sm text-brand-700 underline">
          ← {C.title}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">{C.labelsTitle}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{C.labelsIntro}</p>
      </div>
      <form method="get" className="flex gap-2 print:hidden">
        <Input name="q" defaultValue={q} aria-label={C.searchItems} placeholder={C.searchItems} />
        <button
          type="submit"
          className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white"
        >
          {C.find}
        </button>
      </form>
      {items.length ? (
        <>
          <div className="print:hidden">
            <PrintButton label={C.printLabels} />
          </div>
          <LabelSheet key={q} items={items} />
          {manager && (
            <section className="space-y-2 print:hidden">
              <h2 className="font-semibold">{C.barcode}</h2>
              <p className="text-xs text-ink-500">{C.barcodeHint}</p>
              {found.map((i) => (
                <AdminForm
                  key={i.skuId}
                  action={setBarcodeAction.bind(null, loc)}
                  submitLabel={C.saveBarcode}
                >
                  <input type="hidden" name="skuId" value={i.skuId} />
                  <label className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="w-64 truncate">
                      {i.productName} · {i.title} ({i.skuCode})
                    </span>
                    <Input name="barcode" defaultValue={i.barcode ?? ''} className="w-56" />
                  </label>
                </AdminForm>
              ))}
            </section>
          )}
        </>
      ) : (
        <p className="text-sm text-ink-500">{q ? format(C.noMatch, { q }) : C.noLabels}</p>
      )}
    </div>
  );
}
