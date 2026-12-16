import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { jobs } from '../src/registry';

/** Vercel Cron runs in UTC; the registry is in IST (UTC+5:30). Both must fire at the same times. */
const vercel = JSON.parse(
  readFileSync(new URL('../../../apps/web/vercel.json', import.meta.url), 'utf8'),
) as { crons: { path: string; schedule: string }[] };

function field(expr: string, max: number): number[] {
  const out: number[] = [];
  for (const part of expr.split(',')) {
    const [range, stepText] = part.split('/');
    const step = Number(stepText ?? 1);
    const [lo, hi] =
      range === '*'
        ? [0, max - 1]
        : range!.includes('-')
          ? range!.split('-').map(Number)
          : [Number(range), stepText ? max - 1 : Number(range)];
    for (let v = lo!; v <= hi!; v += step) out.push(v);
  }
  return out;
}

/** Minutes of the day (UTC) a daily-pattern cron fires at; only minute and hour may vary. */
function minutesUtc(cron: string, offsetMin: number): number[] {
  const [m, h, ...rest] = cron.split(' ');
  expect(rest).toEqual(['*', '*', '*']);
  const set = new Set<number>();
  for (const hour of field(h!, 24))
    for (const minute of field(m!, 60))
      set.add((((hour * 60 + minute - offsetMin) % 1440) + 1440) % 1440);
  return [...set].sort((a, b) => a - b);
}

describe('vercel.json crons', () => {
  it('has one entry per job, firing at the same times as the worker schedule', () => {
    expect(vercel.crons.map((c) => c.path).sort()).toEqual(
      jobs.map((j) => `/api/v1/cron/${j.name}`).sort(),
    );
    for (const job of jobs) {
      const entry = vercel.crons.find((c) => c.path === `/api/v1/cron/${job.name}`)!;
      expect([job.name, minutesUtc(entry.schedule, 0)]).toEqual([
        job.name,
        minutesUtc(job.cron, 330),
      ]);
    }
  });
});
