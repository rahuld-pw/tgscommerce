#!/usr/bin/env node
// Validates Conventional Commit subjects for a range, e.g. `node scripts/check-commits.mjs origin/main..HEAD`.
import { execFileSync } from 'node:child_process';

const range = process.argv[2] ?? 'HEAD~1..HEAD';
const TYPES = [
  'feat',
  'fix',
  'docs',
  'style',
  'refactor',
  'perf',
  'test',
  'build',
  'ci',
  'chore',
  'revert',
];
const re = new RegExp(`^(${TYPES.join('|')})(\\([a-z0-9-/]+\\))?!?: \\S.{0,99}$`);

const subjects = execFileSync('git', ['log', '--format=%s', '--no-merges', range], {
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean);
const bad = subjects.filter((s) => !re.test(s));
if (bad.length) {
  console.error(`Commit subjects must follow Conventional Commits (${TYPES.join(', ')}):`);
  for (const s of bad) console.error(`  ✗ ${s}`);
  process.exit(1);
}
console.log(`${subjects.length} commit subject(s) OK`);
