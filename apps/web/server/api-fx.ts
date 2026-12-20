import 'server-only';
import { NextResponse } from 'next/server';
import type { AdminContext, CodeMiss, FulfilmentDeps } from '@gk/core';
import type { SessionUser } from '@gk/auth';
import { uuidSchema } from '@gk/validators';
import { apiError, handleApiError, requireApiUser } from './api';
import { type UserActor, fulfilmentActor, fulfilmentDeps } from './fulfilment';
import { adminContext, sendSoon } from './services';

/**
 * REST helpers for store mode and agent mode (Phase 8). The route only authenticates; every
 * core service checks the caller's role for the location or shipment.
 */
export interface FxCall {
  user: SessionUser;
  deps: FulfilmentDeps;
  actor: UserActor;
  ctx: () => Promise<AdminContext>;
}

export const noStore = { 'Cache-Control': 'private, no-store' };

export async function fxRoute(fn: (c: FxCall) => Promise<unknown>): Promise<Response> {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    const data = await fn({
      user,
      deps: await fulfilmentDeps(),
      actor: await fulfilmentActor(user),
      ctx: () => adminContext(user),
    });
    sendSoon();
    return NextResponse.json(data, { headers: noStore });
  } catch (e) {
    return handleApiError(e);
  }
}

export const badId = (id: string) => !uuidSchema.safeParse(id).success;
export const notFoundResponse = () => apiError(404, 'not_found');

/** A wrong pickup code / OTP is reported in the body (the attempt is logged). */
export function missBody(m: CodeMiss, what: string) {
  return {
    ok: false,
    message: m.lockedUntil
      ? `too many wrong tries; the ${what} is locked for 15 minutes`
      : `that ${what} is not right`,
    attemptsLeft: m.attemptsLeft,
    lockedUntil: m.lockedUntil?.toISOString() ?? null,
  };
}

const iso = (d: Date | string | null) => (d == null ? null : new Date(d).toISOString());

/** Stock-count rows carry Dates; the API sends ISO strings. */
export function countJson<
  T extends { createdAt: Date; submittedAt: Date | null; approvedAt: Date | null },
>(c: T) {
  return {
    ...c,
    createdAt: iso(c.createdAt)!,
    submittedAt: iso(c.submittedAt),
    approvedAt: iso(c.approvedAt),
  };
}

/** Multipart photo fields → File list (validated and stored by saveProofPhotos). */
export function files(fd: FormData, name: string) {
  return fd.getAll(name);
}

export async function formData(req: Request): Promise<FormData | Response> {
  try {
    return await req.formData();
  } catch {
    return apiError(400, 'invalid_form', 'send multipart/form-data');
  }
}
