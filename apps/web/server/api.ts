import 'server-only';
import { NextResponse } from 'next/server';
import type { z } from 'zod';
import { AuthError, type SessionUser } from '@gk/auth';
import { logger } from '@gk/logger';
import { currentUser } from './auth';

/** Uniform JSON error body for the REST API: `{ error: { code, message } }`. */
export function apiError(
  status: number,
  code: string,
  message?: string,
  extraHeaders?: Record<string, string>,
) {
  return NextResponse.json(
    { error: { code, message: message ?? code } },
    { status, headers: extraHeaders },
  );
}

export async function parseJson<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<z.infer<S> | Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError(400, 'invalid_json');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    return apiError(
      422,
      'validation_error',
      parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    );
  return parsed.data;
}

export async function requireApiUser(): Promise<SessionUser | Response> {
  const user = await currentUser();
  return user ?? apiError(401, 'unauthenticated');
}

const AUTH_STATUS: Record<string, number> = {
  invalid_phone: 422,
  invalid_otp: 401,
  invalid_credentials: 401,
  rate_limited: 429,
  blocked: 403,
  unauthenticated: 401,
  forbidden: 403,
  provider_error: 502,
};

/** Map thrown errors to API responses without leaking internals. */
export function handleApiError(err: unknown): Response {
  if (err instanceof AuthError) {
    return apiError(
      AUTH_STATUS[err.code] ?? 400,
      err.code,
      undefined,
      err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : undefined,
    );
  }
  logger.error({ err }, 'unhandled API error');
  return apiError(500, 'internal_error');
}
