import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/store', () => ({ kv: { get: vi.fn(), set: vi.fn(), del: vi.fn() } }));

const { pushRecent } = await import('../lib/recent');

describe('recently viewed (D-187)', () => {
  it('puts the latest first, without repeats, and keeps 8', () => {
    let list = pushRecent([], { slug: 'a', name: 'A', kit: false });
    list = pushRecent(list, { slug: 'b', name: 'B', kit: true });
    list = pushRecent(list, { slug: 'a', name: 'A', kit: false });
    expect(list.map((x) => x.slug)).toEqual(['a', 'b']);
    for (let i = 0; i < 12; i++) list = pushRecent(list, { slug: `s${i}`, name: 'x', kit: false });
    expect(list).toHaveLength(8);
    expect(list[0]!.slug).toBe('s11');
  });
});
