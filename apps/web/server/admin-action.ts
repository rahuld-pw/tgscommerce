import 'server-only';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type AdminContext, DomainError } from '@gk/core';
import { logger } from '@gk/logger';
import { requirePanel } from './auth';
import { adminContext } from './services';
import { reportError } from './report-error';

export type FormState = { ok: boolean; message: string; errors?: string[]; at: number } | null;

/** Run an admin mutation from a form; permission checks happen inside the core service. */
export function runAdmin(
  fn: (ctx: AdminContext) => Promise<string | void>,
  revalidate: string[] = ['/admin'],
): Promise<FormState> {
  return runPanelAction('admin', fn, revalidate);
}

/**
 * Store-panel mutation (staff, managers, admins). Location-level permissions are checked by
 * the core inventory services.
 */
export function runStore(
  fn: (ctx: AdminContext) => Promise<string | void>,
  revalidate: string[] = ['/store', '/admin'],
): Promise<FormState> {
  return runPanelAction('store', fn, revalidate);
}

async function runPanelAction(
  panel: 'admin' | 'store',
  fn: (ctx: AdminContext) => Promise<string | void>,
  revalidate: string[],
): Promise<FormState> {
  const user = await requirePanel(panel, `/${panel}`);
  const ctx = await adminContext(user);
  try {
    const message = (await fn(ctx)) ?? 'Saved';
    for (const p of revalidate) revalidatePath(p, 'layout');
    return { ok: true, message, at: Date.now() };
  } catch (e) {
    if (e instanceof DomainError) {
      // Row-level problems (CSV imports) travel in `details.errors`.
      const d = e.details as { errors?: unknown } | undefined;
      const errors = Array.isArray(d?.errors)
        ? d.errors.filter((x): x is string => typeof x === 'string')
        : undefined;
      return {
        ok: false,
        message: e.message,
        ...(errors?.length ? { errors } : {}),
        at: Date.now(),
      };
    }
    if (e instanceof z.ZodError)
      return {
        ok: false,
        message: 'Please fix these fields',
        errors: e.issues.map((i) => `${i.path.join('.') || 'form'}: ${i.message}`),
        at: Date.now(),
      };
    logger.error({ err: e, panel }, 'panel action failed');
    void reportError(e, { area: 'panel', panel });
    return { ok: false, message: 'Something went wrong', at: Date.now() };
  }
}

// ---- FormData readers (empty → undefined/null so Zod defaults apply) ----
export const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
};
export const nullable = (fd: FormData, k: string) => str(fd, k) ?? null;
export const int = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v === undefined ? undefined : Number(v);
};
export const bool = (fd: FormData, k: string) => fd.get(k) === 'on' || fd.get(k) === 'true';
/** Rupees text → paise (NaN makes the Zod schema reject it). */
export const paise = (fd: FormData, k: string) => {
  const v = str(fd, k);
  if (v === undefined) return undefined;
  const s = v.replace(/[,\s₹]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : Number.NaN;
};
export const percentBp = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v === undefined ? undefined : Math.round(Number(v) * 100);
};
export const list = (fd: FormData, k: string) =>
  fd.getAll(k).filter((v): v is string => typeof v === 'string' && v !== '');
