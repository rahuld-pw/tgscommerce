'use client';

import { useState } from 'react';
import type { OrderSummary } from '@gk/core';
import { reorderAction } from '@/app/actions/growth';
import { InlineForm } from '@/components/account/inline-form';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

const R = t.growth.reorder;

/** A sibling's earlier order, again, with this child's name on the labels (D-154). */
export function ChildReorder({ kidName, orders }: { kidName: string; orders: OrderSummary[] }) {
  const [orderNo, setOrderNo] = useState(orders[0]!.orderNo);
  return (
    <div className="mt-3 space-y-3">
      <label className="block">
        <span className="mb-1 block font-medium">{R.pickOrder}</span>
        <select
          value={orderNo}
          onChange={(e) => setOrderNo(e.target.value)}
          className="h-10 w-full rounded-xl border border-ink-300/80 bg-white px-3"
        >
          {orders.map((o) => (
            <option key={o.orderNo} value={o.orderNo}>
              {o.orderNo} · {formatInr(o.totalPaise)}
            </option>
          ))}
        </select>
      </label>
      <InlineForm
        key={orderNo}
        action={reorderAction.bind(null, orderNo)}
        submitLabel={format(R.forSibling, { name: kidName })}
      >
        <input type="hidden" name="childName" value={kidName} />
      </InlineForm>
    </div>
  );
}
