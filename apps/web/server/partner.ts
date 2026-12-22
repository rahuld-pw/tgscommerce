import 'server-only';
import { defaultRange } from '@gk/core';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;

/** Partner dashboard query: school id and an IST date range (defaults: last 30 days). */
export function partnerParams(sp: Record<string, string | string[] | undefined>) {
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  const def = defaultRange();
  const from = DATE.test(one('from') ?? '') ? one('from')! : def.from;
  const to = DATE.test(one('to') ?? '') ? one('to')! : def.to;
  const school = one('school');
  return { from, to, school: school && UUID.test(school) ? school : null };
}
