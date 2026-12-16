import { describe, expect, it } from 'vitest';
import { runtimeDatabaseUrl } from '../src/client';

const tx = 'postgresql://postgres.abc:p%40ss@aws-1-ap-south-1.pooler.supabase.com:6543/postgres';

describe('runtimeDatabaseUrl', () => {
  it('switches a Supabase transaction pooler URL to the session pooler', () => {
    expect(runtimeDatabaseUrl(tx, 'session')).toBe(
      'postgresql://postgres.abc:p%40ss@aws-1-ap-south-1.pooler.supabase.com:5432/postgres',
    );
  });
  it('leaves the URL alone without session mode', () => {
    expect(runtimeDatabaseUrl(tx, undefined)).toBe(tx);
  });
  it('leaves other hosts alone', () => {
    const local = 'postgres://gk:gk@localhost:6543/gurukulam';
    expect(runtimeDatabaseUrl(local, 'session')).toBe(local);
  });
});
