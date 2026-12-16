#!/usr/bin/env node
/**
 * Lighthouse budget check (docs/PERFORMANCE.md): mobile, simulated 4G (150 ms RTT, 1.6 Mbps,
 * 4x CPU slowdown). Usage, against a running production build:
 *   node scripts/lighthouse.mjs [baseUrl] [path ...]
 * Needs Chrome (CHROME_PATH) and network access to fetch lighthouse through npx.
 */
/* eslint-disable no-console -- a CLI report */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BUDGET = {
  performance: 0.9,
  accessibility: 0.95,
  'best-practices': 0.95,
  lcpMs: 2500,
  tbtMs: 200,
  cls: 0.1,
  scriptKiB: 250,
  totalKiB: 600,
};

const [base = 'http://localhost:3000', ...rest] = process.argv.slice(2);
const paths = rest.length ? rest : ['/c/books', '/'];
const dir = mkdtempSync(join(tmpdir(), 'gk-lh-'));
let failed = false;

function run(url, out) {
  execFileSync(
    'npx',
    [
      '--yes',
      'lighthouse@12',
      url,
      '--form-factor=mobile',
      '--throttling-method=simulate',
      '--only-categories=performance,accessibility,best-practices',
      '--chrome-flags=--headless --no-sandbox',
      '--output=json',
      `--output-path=${out}`,
      '--quiet',
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  return JSON.parse(readFileSync(out, 'utf8'));
}

for (const [i, path] of paths.entries()) {
  const out = join(dir, `${i}.json`);
  let r = run(base + path, out);
  // Lighthouse occasionally fails to record the trace (NO_NAVSTART); one retry.
  if (r.runtimeError) r = run(base + path, out);
  const a = r.audits;
  const kib = (type) =>
    (a['resource-summary'].details.items.find((x) => x.resourceType === type)?.transferSize ?? 0) /
    1024;
  const checks = [
    ...['performance', 'accessibility', 'best-practices'].map((k) => [
      k,
      r.categories[k].score,
      BUDGET[k],
      '>=',
    ]),
    ['LCP ms', a['largest-contentful-paint'].numericValue, BUDGET.lcpMs, '<='],
    ['TBT ms', a['total-blocking-time'].numericValue, BUDGET.tbtMs, '<='],
    ['CLS', a['cumulative-layout-shift'].numericValue, BUDGET.cls, '<='],
    ['script KiB', kib('script'), BUDGET.scriptKiB, '<='],
    ['total KiB', kib('total'), BUDGET.totalKiB, '<='],
  ];
  console.log(path);
  for (const [name, value, limit, op] of checks) {
    const ok = op === '>=' ? value >= limit : value <= limit;
    if (!ok) failed = true;
    console.log(
      `  ${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(15)} ${Number(value).toFixed(2)} (${op} ${limit})`,
    );
  }
}
process.exit(failed ? 1 : 0);
