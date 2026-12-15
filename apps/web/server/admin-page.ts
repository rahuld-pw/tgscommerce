import 'server-only';
import { notFound } from 'next/navigation';
import { DomainError } from '@gk/core';
import { requirePanel } from './auth';
import { adminContext } from './services';

/** Admin context for a page render (layout already enforced panel access). */
export async function pageAdmin() {
  const user = await requirePanel('admin', '/admin');
  return { user, ctx: await adminContext(user) };
}

/** Store-panel page context (staff, managers and admins). */
export async function pageStore() {
  const user = await requirePanel('store', '/store');
  return { user, ctx: await adminContext(user) };
}

/** Await a core read; its `not_found` (or a forbidden peek at another store) becomes a 404. */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof DomainError && (e.code === 'not_found' || e.code === 'forbidden')) notFound();
    throw e;
  }
}
