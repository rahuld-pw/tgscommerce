import { countDetail } from '@gk/core';
import { Button, Card, CardTitle, Input } from '@gk/ui';
import { addCountItemAction, decideCountAction, saveCountAction } from '@/app/actions/inventory';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { StatusBadge } from '@/components/inventory/status-badge';
import { t } from '@/lib/i18n';
import { dateTime, signed } from '@/lib/inventory-format';
import { orNotFound, pageStore } from '@/server/admin-page';

export default async function CountPage({ params }: PageProps<'/store/[loc]/counts/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageStore();
  const { count, items, can } = await orNotFound(countDetail(ctx, id));
  const hidden = <input type="hidden" name="countId" value={count.id} />;
  const sheet = (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="count-sheet">
        <thead className="text-left text-ink-500">
          <tr>
            <th className="py-1 pr-3">{t.inventory.skuCode}</th>
            <th className="pr-3">{t.inventory.item}</th>
            <th className="pr-3 text-right">{t.inventory.expected}</th>
            <th className="pr-3 text-right">{t.inventory.counted}</th>
            <th className="text-right">{t.inventory.variance}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className="border-t border-ink-100">
              <td className="py-1 pr-3 font-medium">{i.skuCode}</td>
              <td className="pr-3">
                {i.productName}
                {i.title && i.title !== i.productName ? ` – ${i.title}` : ''}
              </td>
              <td className="pr-3 text-right tabular-nums">{i.systemQty}</td>
              <td className="py-1 pr-3 text-right">
                {can.edit ? (
                  <Input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    name={`count:${i.id}`}
                    defaultValue={i.countedQty ?? ''}
                    aria-label={`${t.inventory.counted} ${i.skuCode}`}
                    className="ml-auto h-9 w-24 text-right tabular-nums"
                  />
                ) : (
                  <span className="tabular-nums">{i.countedQty ?? '–'}</span>
                )}
              </td>
              <td
                className={`text-right tabular-nums ${i.variance ? 'font-semibold text-danger' : 'text-ink-500'}`}
              >
                {i.variance == null ? '' : signed(i.variance)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">
          {t.inventory.counts}: {count.scopeNote?.split('\n')[0]}
        </h1>
        <StatusBadge status={count.status} />
      </div>
      <p className="text-sm text-ink-500">
        {dateTime(count.createdAt)}
        {count.countedByName ? ` · ${count.countedByName}` : ''} · {count.counted}/{count.items}{' '}
        {t.inventory.counted.toLowerCase()} · {count.variances} {t.inventory.variance.toLowerCase()}
      </p>
      {count.scopeNote?.includes('\n') && (
        <p className="whitespace-pre-line text-sm text-ink-700">
          {count.scopeNote.split('\n').slice(1).join('\n')}
        </p>
      )}
      <p className="text-xs text-ink-500">{t.inventory.countHint}</p>

      <Card>
        {can.edit ? (
          <AdminForm
            action={saveCountAction}
            submitLabel={t.inventory.saveCounts}
            variant="secondary"
          >
            {hidden}
            {sheet}
            <Button type="submit" name="intent" value="submit">
              {t.inventory.submitCount}
            </Button>
          </AdminForm>
        ) : (
          sheet
        )}
      </Card>

      {can.edit && (
        <Card>
          <CardTitle>{t.inventory.addLine}</CardTitle>
          <AdminForm
            action={addCountItemAction}
            submitLabel={t.inventory.addLine}
            className="mt-3 flex flex-wrap items-end gap-3"
            resetOnSuccess
          >
            {hidden}
            <Field name="skuCode" label={t.inventory.skuCode} required />
          </AdminForm>
        </Card>
      )}

      {can.decide && (
        <Card>
          <AdminForm
            action={decideCountAction}
            submitLabel={t.inventory.approveCount}
            submitName="decision"
            submitValue="approve"
          >
            {hidden}
            <Field name="reason" label={t.inventory.notes} />
            <Button type="submit" name="decision" value="reject" variant="danger">
              {t.inventory.rejectCount}
            </Button>
          </AdminForm>
        </Card>
      )}
    </div>
  );
}
