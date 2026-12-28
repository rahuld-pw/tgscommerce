import { notFound } from 'next/navigation';
import { can, listPincodes } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { importPincodesAction, savePincodeAction } from '@/app/admin/pincodes-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid } from '@/components/admin/fields';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export const metadata = { robots: { index: false } };

const P = t.pincodes;

/** Pincodes the shop knows: add one, upload a list, search (D-199). */
export default async function PincodesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { ctx } = await pageAdmin();
  if (!can(ctx.actor, 'locations.write')) notFound();
  const { q } = await searchParams;
  const list = await listPincodes(ctx, { q, limit: 100 });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{P.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{P.intro}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-3">{P.addTitle}</CardTitle>
          <p className="mb-3 text-sm text-ink-500">{P.addHint}</p>
          <AdminForm action={savePincodeAction} submitLabel={P.save} resetOnSuccess>
            <Grid>
              <Field id="pc-pincode" name="pincode" label={P.pincode} inputMode="numeric" required />
              <Field id="pc-city" name="city" label={P.city} />
              <Field id="pc-state" name="state" label={P.state} />
              <div className="grid grid-cols-2 gap-2">
                <Field id="pc-lat" name="lat" label={P.lat} inputMode="decimal" />
                <Field id="pc-lng" name="lng" label={P.lng} inputMode="decimal" />
              </div>
            </Grid>
          </AdminForm>
        </Card>
        <Card>
          <CardTitle className="mb-3">{P.uploadTitle}</CardTitle>
          <p className="mb-3 text-sm text-ink-500">{P.uploadHint}</p>
          <AdminForm
            action={importPincodesAction}
            submitLabel={P.upload}
            encType="multipart/form-data"
            resetOnSuccess
          >
            <input
              name="file"
              type="file"
              accept=".csv,text/csv"
              aria-label={P.file}
              required
              className="block w-full text-sm"
            />
          </AdminForm>
        </Card>
      </div>
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <CardTitle>{P.listTitle}</CardTitle>
          <Badge tone="neutral">{format(P.total, { n: list.total })}</Badge>
          {list.noCoords > 0 ? (
            <Badge tone="warning">{format(P.noCoordsCount, { n: list.noCoords })}</Badge>
          ) : null}
          <form className="ml-auto flex gap-2">
            <input
              name="q"
              defaultValue={q ?? ''}
              placeholder={P.search}
              aria-label={P.search}
              className="rounded-xl px-3 py-1.5 text-sm ring-1 ring-ink-300"
            />
          </form>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="pincode-table">
            <thead>
              <tr>
                <th>{P.pincode}</th>
                <th>{P.city}</th>
                <th>{P.state}</th>
                <th>{P.coords}</th>
              </tr>
            </thead>
            <tbody>
              {list.rows.map((r) => (
                <tr key={r.pincode}>
                  <td className="font-mono">{r.pincode}</td>
                  <td>{r.city}</td>
                  <td>{r.state}</td>
                  <td className="tabular-nums">
                    {r.lat != null ? (
                      `${r.lat.toFixed(4)}, ${r.lng!.toFixed(4)}`
                    ) : (
                      <Badge tone="warning">{P.missing}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
