import { describe, expect, it } from 'vitest';
import { customerEvents, customerScans } from '../src/orders/timeline';

describe('customer timelines (D-202)', () => {
  it('shows a courier booking after "ready to ship" once', () => {
    type Row = { status: Parameters<typeof customerEvents>[0][number]['status']; at: string };
    const input: Row[] = [
      { status: 'confirmed', at: '1' },
      { status: 'packing', at: '2' },
      { status: 'ready_to_ship', at: '3' },
      { status: 'awb_assigned', at: '4' },
      { status: 'picked_up_by_courier', at: '5' },
    ];
    const rows = customerEvents(input);
    expect(rows.map((r) => r.status)).toEqual([
      'confirmed',
      'packing',
      'ready_to_ship',
      'picked_up_by_courier',
    ]);
  });

  it('merges a scan reported twice, keeping the one with a place', () => {
    const rows = customerScans([
      { at: '2026-12-30T05:09:00Z', status: 'PICKED UP', location: 'Test hub' },
      { at: '2026-12-30T05:09:00Z', status: 'PICKED UP', location: null },
      { at: '2026-12-30T05:10:00Z', status: 'IN TRANSIT', location: null },
      { at: '2026-12-30T05:10:00Z', status: 'IN TRANSIT', location: 'Test hub' },
      { at: '2026-12-31T05:10:00Z', status: 'IN TRANSIT', location: 'Pune hub' },
    ]);
    expect(rows.map((r) => `${r.status}@${r.location}`)).toEqual([
      'PICKED UP@Test hub',
      'IN TRANSIT@Test hub',
      'IN TRANSIT@Pune hub',
    ]);
  });
});
