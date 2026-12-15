import { adminCategories, adminSchools } from '@gk/core';
import { Card } from '@gk/ui';
import { saveKit } from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { KitForm } from '@/components/admin/kit-form';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function NewKitPage() {
  const { ctx } = await pageAdmin();
  const [cats, schools] = await Promise.all([adminCategories(ctx), adminSchools(ctx)]);
  return (
    <Card className="max-w-3xl">
      <h1 className="mb-4 text-2xl font-semibold">{t.admin.new} kit</h1>
      <AdminForm action={saveKit} submitLabel="Create">
        <KitForm
          categories={cats.map((c) => ({ value: c.id, label: c.path }))}
          schools={schools.map((s) => ({ value: s.id, label: s.name }))}
        />
      </AdminForm>
    </Card>
  );
}
