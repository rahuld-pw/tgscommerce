import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { jobs } from '../src/registry';

/**
 * Vercel Cron runs in UTC; the registry is in IST (UTC+5:30). `vercel.pro.json` must fire at the
 * same times as the worker. `vercel.json` is either the same, or the Hobby variant (Hobby allows
 * one run a day per cron): each job once a day, at a time the worker also runs it (D-105).
 */
type VercelConfig = { crons: { path: string; schedule: string }[] };
const read = (name: string) =>
  JSON.parse(
    readFileSync(new URL(`../../../apps/web/${name}`, import.meta.url), 'utf8'),
  ) as VercelConfig;
const pro = read('vercel.pro.json');
const vercel = read('vercel.json');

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

const paths = (c: VercelConfig) => c.crons.map((x) => x.path).sort();
const entry = (c: VercelConfig, job: string) =>
  c.crons.find((x) => x.path === `/api/v1/cron/${job}`)!;

describe('vercel crons', () => {
  it('vercel.pro.json has one entry per job, at the same times as the worker schedule', () => {
    expect(paths(pro)).toEqual(jobs.map((j) => `/api/v1/cron/${j.name}`).sort());
    for (const job of jobs)
      expect([job.name, minutesUtc(entry(pro, job.name).schedule, 0)]).toEqual([
        job.name,
        minutesUtc(job.cron, 330),
      ]);
  });

  it('vercel.json is the Pro schedule or the once-a-day Hobby variant of it', () => {
    expect(paths(vercel)).toEqual(paths(pro));
    const same = vercel.crons.every(
      (c) => c.schedule === pro.crons.find((p) => p.path === c.path)!.schedule,
    );
    if (same) return;
    for (const job of jobs) {
      const runs = minutesUtc(entry(vercel, job.name).schedule, 0);
      expect([job.name, runs.length]).toEqual([job.name, 1]);
      expect(minutesUtc(job.cron, 330)).toContain(runs[0]);
    }
  });
});
