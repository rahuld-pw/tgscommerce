import { adminCategories, adminSchools, adminTerms } from '@gk/core';
import { Card } from '@gk/ui';
import { saveProduct } from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { ProductForm } from '@/components/admin/product-form';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function NewProductPage() {
  const { ctx } = await pageAdmin();
  const [cats, schools, terms] = await Promise.all([
    adminCategories(ctx),
    adminSchools(ctx),
    adminTerms(ctx),
  ]);
  return (
    <Card className="max-w-2xl">
      <h1 className="mb-4 text-2xl font-semibold">
        {t.admin.new} {t.admin.products.toLowerCase()}
      </h1>
      <AdminForm action={saveProduct} submitLabel="Create">
        <ProductForm
          terms={terms}
          categories={cats.map((c) => ({ value: c.id, label: c.path }))}
          schools={schools.map((s) => ({ value: s.id, label: s.name }))}
        />
      </AdminForm>
    </Card>
  );
}
