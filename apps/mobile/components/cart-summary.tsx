import { formatInr } from '@gk/api-client';
import { Text } from 'react-native';
import type { Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';
import { Card, H2, Muted, Row } from './ui';

export function CartSummary({ quote }: { quote: Schemas['CartQuote'] }) {
  const x = quote.totals;
  return (
    <Card>
      <H2>{t.cart.summary}</H2>
      <Row label={t.cart.mrp} value={formatInr(x.mrpPaise)} />
      {x.offerDiscountPaise ? (
        <Row label={t.cart.offers} value={`−${formatInr(x.offerDiscountPaise)}`} />
      ) : null}
      {x.couponDiscountPaise ? (
        <Row label={t.cart.couponDiscount} value={`−${formatInr(x.couponDiscountPaise)}`} />
      ) : null}
      <Row
        label={t.cart.deliveryFee}
        value={x.shippingPaise ? formatInr(x.shippingPaise) : t.cart.free}
      />
      <Row label={t.cart.total} value={formatInr(x.totalPaise)} />
      {x.savingsPaise ? (
        <Text className="text-sm text-success">
          {format(t.cart.savings, { amount: formatInr(x.savingsPaise) })}
        </Text>
      ) : null}
      <Muted>{t.cart.gstIncluded}</Muted>
    </Card>
  );
}
