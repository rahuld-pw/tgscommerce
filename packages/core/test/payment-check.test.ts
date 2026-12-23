import { describe, expect, it } from 'vitest';
import { comparePayments } from '../src/payments/check';

const at = new Date('2027-01-05T06:00:00Z');
const refund = (id: string, amount: number, status: string) => ({
  id: `r-${id}`,
  provider_refund_id: id,
  status,
  amount,
  order_no: 'GK-270105-00001',
  created_at: at,
});

describe('comparePayments refunds (D-161)', () => {
  it('flags refunds missing, different in amount or settled differently', () => {
    const ours = [
      refund('rfnd_same', 500, 'processed'),
      refund('rfnd_amount', 500, 'processed'),
      refund('rfnd_status', 700, 'pending'),
      refund('rfnd_gone', 900, 'processed'),
    ];
    const theirs = [
      {
        id: 'rfnd_same',
        paymentId: 'p1',
        amountPaise: 500,
        status: 'processed' as const,
        createdAt: at,
      },
      {
        id: 'rfnd_amount',
        paymentId: 'p2',
        amountPaise: 400,
        status: 'processed' as const,
        createdAt: at,
      },
      {
        id: 'rfnd_status',
        paymentId: 'p3',
        amountPaise: 700,
        status: 'processed' as const,
        createdAt: at,
      },
      {
        id: 'rfnd_new',
        paymentId: 'p4',
        amountPaise: 300,
        status: 'processed' as const,
        createdAt: at,
      },
    ];
    const issues = comparePayments({
      ours: [],
      oursById: new Map(),
      theirs: [],
      inDay: () => true,
      ourRefunds: ours,
      ourRefundsById: new Map(ours.map((r) => [r.provider_refund_id, r])),
      theirRefunds: theirs,
    });
    expect(issues.map((i) => [i.kind, i.ref])).toEqual([
      ['refund_amount', 'rfnd_amount'],
      ['refund_status', 'rfnd_status'],
      ['refund_missing_here', 'rfnd_new'],
      ['refund_missing_at_provider', 'rfnd_gone'],
    ]);
  });
});
