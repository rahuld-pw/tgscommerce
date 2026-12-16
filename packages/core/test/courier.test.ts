import { describe, expect, it } from 'vitest';
import { courierPath } from '../src/fulfilment/courier';

describe('courierPath', () => {
  it('walks forward through skipped steps', () => {
    expect(courierPath('awb_assigned', 'delivered')).toEqual([
      'picked_up_by_courier',
      'in_transit',
      'out_for_delivery',
      'delivered',
    ]);
    expect(courierPath('in_transit', 'ndr')).toEqual(['ndr']);
    expect(courierPath('ndr', 'out_for_delivery')).toEqual(['out_for_delivery']);
    expect(courierPath('out_for_delivery', 'rto_delivered')).toEqual([
      'rto_initiated',
      'rto_delivered',
    ]);
  });

  it('ignores backwards, repeated, terminal and cancel updates', () => {
    expect(courierPath('out_for_delivery', 'in_transit')).toEqual([]);
    expect(courierPath('in_transit', 'in_transit')).toEqual([]);
    expect(courierPath('rto_initiated', 'delivered')).toEqual([]);
    expect(courierPath('delivered', 'rto_initiated')).toEqual([]);
    expect(courierPath('awb_assigned', 'cancelled')).toEqual([]);
    // Before booking the feed cannot move anything (staff/admin book).
    expect(courierPath('ready_to_ship', 'in_transit')).toEqual([]);
  });
});
