import { adminCategories, adminSchools, adminTerms, brandOptions } from '@gk/core';
import { Card } from '@gk/ui';
import { saveProduct } from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { ProductForm } from '@/components/admin/product-form';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { classesReady } from '@/server/classes';

export default async function NewProductPage() {
  await classesReady();
  const { ctx } = await pageAdmin();
  const [cats, schools, terms, brands] = await Promise.all([
    adminCategories(ctx),
    adminSchools(ctx),
    adminTerms(ctx),
    brandOptions(ctx.db),
  ]);
  return (
    <Card className="max-w-2xl">
      <h1 className="mb-4 text-2xl font-semibold">{t.admin.newProduct}</h1>
      <AdminForm action={saveProduct} submitLabel="Create">
        <ProductForm
          terms={terms}
          brands={brands.map((b) => ({
            value: b.id,
            label: b.active ? b.name : `${b.name} (${t.brands.hidden})`,
          }))}
          categories={cats.map((c) => ({ value: c.id, label: c.path }))}
          schools={schools.map((s) => ({ value: s.id, label: s.name }))}
        />
      </AdminForm>
    </Card>
  );
}
