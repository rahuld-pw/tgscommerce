import Link from 'next/link';
import type { Route } from 'next';
import { listBrands } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { saveBrandAction } from '@/app/admin/brands-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { BrandForm } from '@/components/admin/brand-form';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { storage } from '@/server/services';

const B = t.brands;

/** Brands with logos, maker and supplier details (D-177). */
export default async function AdminBrandsPage() {
  const { ctx } = await pageAdmin();
  const brands = await listBrands(ctx);
  const s = storage();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{B.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{B.intro}</p>
      </div>
      <Card>
        {brands.length ? (
          <table className="w-full text-sm" data-testid="brand-table">
            <thead>
              <tr className="text-left text-ink-500">
                <th className="py-1">{B.name}</th>
                <th>{B.maker}</th>
                <th>{B.supplierCol}</th>
                <th className="text-right">{B.products}</th>
              </tr>
            </thead>
            <tbody>
              {brands.map((b) => (
                <tr key={b.id} className="border-t border-ink-100">
                  <td className="py-2">
                    <Link
                      href={`/admin/brands/${b.id}` as Route}
                      className="flex items-center gap-2 font-medium text-brand-700 hover:underline"
                    >
                      {b.logoKey ? (
                        // eslint-disable-next-line @next/next/no-img-element -- small admin thumbnail
                        <img
                          src={s.publicUrl(b.logoKey)}
                          alt=""
                          className="size-8 rounded bg-white object-contain ring-1 ring-ink-200"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="grid size-8 place-items-center rounded bg-ink-100 text-xs font-bold text-ink-500"
                        >
                          {b.name.slice(0, 1)}
                        </span>
                      )}
                      {b.name}
                    </Link>
                    {!b.active && (
                      <Badge tone="neutral" className="ml-10">
                        {B.hidden}
                      </Badge>
                    )}
                  </td>
                  <td>{b.manufacturerName ?? '—'}</td>
                  <td>{b.supplierName ?? '—'}</td>
                  <td className="text-right">{b.products}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-ink-500">{B.empty}</p>
        )}
      </Card>
      <Card className="max-w-3xl space-y-4">
        <CardTitle>{B.add}</CardTitle>
        <AdminForm action={saveBrandAction} submitLabel={B.create} encType="multipart/form-data">
          <BrandForm />
        </AdminForm>
      </Card>
    </div>
  );
}
