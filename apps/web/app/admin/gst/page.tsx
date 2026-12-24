import { gstReturn, type GstSection } from '@gk/core';
import { Badge, Button, Card, CardTitle } from '@gk/ui';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { readGstParams } from '@/server/gst';

const G = t.gst;
const C = G.cols;
const input = 'rounded-md border border-ink-300 px-3 py-1.5';
const inr = (p: number) => formatInr(p);
const istDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });

/** GSTR-1 tables for one month (D-163), each with a CSV download. */
export default async function GstPage({ searchParams }: PageProps<'/admin/gst'>) {
  const p = readGstParams(await searchParams);
  const { ctx } = await pageAdmin();
  const r = await gstReturn(ctx, p);
  const csv = (section: GstSection) =>
    `/admin/gst/csv?${new URLSearchParams({ month: r.month, gstin: r.gstin, section })}`;
  const tax = (x: { igstPaise: number; cgstPaise: number; sgstPaise: number }) =>
    x.igstPaise + x.cgstPaise + x.sgstPaise;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{G.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{G.intro}</p>
      </div>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <label className="text-sm">
          <span className="block text-ink-700">{G.month}</span>
          <input type="month" name="month" defaultValue={r.month} className={input} />
        </label>
        {r.gstins.length > 1 ? (
          <label className="text-sm">
            <span className="block text-ink-700">{G.gstin}</span>
            <select name="gstin" defaultValue={r.gstin} className={input}>
              {r.gstins.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
        ) : null}
        <Button type="submit" variant="secondary">
          {G.show}
        </Button>
      </form>

      <div className="grid gap-4 sm:grid-cols-4" data-testid="gst-summary">
        <Stat
          label={G.gstin}
          value={r.gstin || '—'}
          hint={`${G.sellerState}: ${r.sellerState ?? '—'}`}
        />
        <Stat label={G.invoices} value={String(r.totals.invoices)} />
        <Stat
          label={G.gross}
          value={inr(r.totals.gross.taxablePaise)}
          hint={`${G.tax}: ${inr(tax(r.totals.gross))}`}
        />
        <Stat
          label={G.returns}
          value={inr(r.totals.returns.taxablePaise)}
          hint={`${G.tax}: ${inr(tax(r.totals.returns))}`}
        />
      </div>

      {r.warnings.length ? (
        <Card data-testid="gst-warnings">
          <CardTitle className="mb-2">{G.warnings}</CardTitle>
          <ul className="list-disc pl-5 text-sm text-ink-700">
            {r.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Section id="b2b" href={csv('b2b')} empty={!r.b2b.length}>
        <thead>
          <tr>
            <th>{C.receiverGstin}</th>
            <th>{C.receiverName}</th>
            <th>{C.invoiceNo}</th>
            <th>{C.date}</th>
            <th>{C.value}</th>
            <th>{C.pos}</th>
            <th>{C.rate}</th>
            <th>{C.taxable}</th>
            <th>{C.igst}</th>
            <th>{C.cgst}</th>
            <th>{C.sgst}</th>
          </tr>
        </thead>
        <tbody>
          {r.b2b.map((x) => (
            <tr key={`${x.invoiceNo}-${x.ratePct}`}>
              <td>{x.receiverGstin}</td>
              <td>{x.receiverName}</td>
              <td>{x.invoiceNo}</td>
              <td>{istDate(x.invoiceDate)}</td>
              <td>{inr(x.invoiceValuePaise)}</td>
              <td>{x.placeOfSupply}</td>
              <td>{x.ratePct}</td>
              <td>{inr(x.taxablePaise)}</td>
              <td>{inr(x.igstPaise)}</td>
              <td>{inr(x.cgstPaise)}</td>
              <td>{inr(x.sgstPaise)}</td>
            </tr>
          ))}
        </tbody>
      </Section>

      <Section id="b2cs" href={csv('b2cs')} empty={!r.b2cs.length}>
        <thead>
          <tr>
            <th>{C.pos}</th>
            <th>{C.type}</th>
            <th>{C.rate}</th>
            <th>{C.taxable}</th>
            <th>{C.igst}</th>
            <th>{C.cgst}</th>
            <th>{C.sgst}</th>
          </tr>
        </thead>
        <tbody>
          {r.b2cs.map((x) => (
            <tr key={`${x.placeOfSupply}-${x.ratePct}`}>
              <td>{x.placeOfSupply}</td>
              <td>
                <Badge tone={x.interState ? 'info' : 'neutral'}>
                  {x.interState ? C.inter : C.intra}
                </Badge>
              </td>
              <td>{x.ratePct}</td>
              <td>{inr(x.taxablePaise)}</td>
              <td>{inr(x.igstPaise)}</td>
              <td>{inr(x.cgstPaise)}</td>
              <td>{inr(x.sgstPaise)}</td>
            </tr>
          ))}
        </tbody>
      </Section>

      <Section id="b2cl" href={csv('b2cl')} empty={!r.b2cl.length}>
        <thead>
          <tr>
            <th>{C.invoiceNo}</th>
            <th>{C.date}</th>
            <th>{C.value}</th>
            <th>{C.pos}</th>
            <th>{C.rate}</th>
            <th>{C.taxable}</th>
            <th>{C.igst}</th>
          </tr>
        </thead>
        <tbody>
          {r.b2cl.map((x) => (
            <tr key={`${x.invoiceNo}-${x.ratePct}`}>
              <td>{x.invoiceNo}</td>
              <td>{istDate(x.invoiceDate)}</td>
              <td>{inr(x.invoiceValuePaise)}</td>
              <td>{x.placeOfSupply}</td>
              <td>{x.ratePct}</td>
              <td>{inr(x.taxablePaise)}</td>
              <td>{inr(x.igstPaise)}</td>
            </tr>
          ))}
        </tbody>
      </Section>

      <Section id="hsn" href={csv('hsn')} empty={!r.hsn.length}>
        <thead>
          <tr>
            <th>{C.hsn}</th>
            <th>{C.description}</th>
            <th>{C.uqc}</th>
            <th>{C.qty}</th>
            <th>{C.total}</th>
            <th>{C.rate}</th>
            <th>{C.taxable}</th>
            <th>{C.igst}</th>
            <th>{C.cgst}</th>
            <th>{C.sgst}</th>
          </tr>
        </thead>
        <tbody>
          {r.hsn.map((x) => (
            <tr key={`${x.hsn}-${x.ratePct}`}>
              <td>{x.hsn}</td>
              <td>{x.description}</td>
              <td>{x.uqc}</td>
              <td>{x.quantity}</td>
              <td>{inr(x.totalValuePaise)}</td>
              <td>{x.ratePct}</td>
              <td>{inr(x.taxablePaise)}</td>
              <td>{inr(x.igstPaise)}</td>
              <td>{inr(x.cgstPaise)}</td>
              <td>{inr(x.sgstPaise)}</td>
            </tr>
          ))}
        </tbody>
      </Section>

      <Section id="docs" href={csv('docs')} empty={!r.docs.length}>
        <thead>
          <tr>
            <th>{C.series}</th>
            <th>{C.from}</th>
            <th>{C.to}</th>
            <th>{C.count}</th>
            <th>{C.cancelled}</th>
          </tr>
        </thead>
        <tbody>
          {r.docs.map((d) => (
            <tr key={d.series}>
              <td>{d.series}</td>
              <td>{d.from}</td>
              <td>{d.to}</td>
              <td>{d.total}</td>
              <td>{d.cancelled}</td>
            </tr>
          ))}
        </tbody>
      </Section>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <p className="text-xs uppercase tracking-wide text-ink-500">{label}</p>
      <p className="mt-1 text-lg font-semibold">{value}</p>
      {hint ? <p className="mt-1 text-xs text-ink-500">{hint}</p> : null}
    </Card>
  );
}

function Section({
  id,
  href,
  empty,
  children,
}: {
  id: GstSection;
  href: string;
  empty: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{G.sections[id]}</CardTitle>
        <a href={href} className="text-sm text-brand-700 underline" data-testid={`gst-csv-${id}`}>
          {G.download}
        </a>
      </div>
      {empty ? (
        <p className="text-sm text-ink-500">{G.none}</p>
      ) : (
        <div className="overflow-x-auto">
          <table data-testid={`gst-${id}`}>{children}</table>
        </div>
      )}
    </Card>
  );
}
