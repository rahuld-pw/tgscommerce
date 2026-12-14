import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { rateLimit } from '../src';
import { testDb } from './fixtures';

const handle = testDb();
afterAll(() => handle.close());

describe('rateLimit', () => {
  it('allows up to the limit then blocks', async () => {
    const key = `t:${randomUUID()}`;
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await rateLimit(handle.db, key, 3, 60));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results[3]!.retryAfter).toBeGreaterThan(0);
  });

  it('is atomic under concurrency', async () => {
    const key = `t:${randomUUID()}`;
    const results = await Promise.all(
      Array.from({ length: 10 }, () => rateLimit(handle.db, key, 5, 60)),
    );
    expect(results.filter((r) => r.allowed).length).toBe(5);
  });
});
