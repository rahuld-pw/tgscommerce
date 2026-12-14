import 'server-only';
import { parseServerEnv, type ServerEnv } from '@gk/validators';

let cached: ServerEnv | undefined;

/** Validated server env, parsed on first use (so `next build` without secrets still works). */
export function env(): ServerEnv {
  cached ??= parseServerEnv();
  return cached;
}
