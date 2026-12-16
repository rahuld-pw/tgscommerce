import 'server-only';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { DomainError } from '@gk/core';
import { isAuthError, type SessionUser } from '@gk/auth';
import { logger } from '@gk/logger';
import { currentUser } from './auth';
import { reportError } from './report-error';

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
  invalid_email: 422,
  invalid_otp: 401,
  invalid_credentials: 401,
  rate_limited: 429,
  blocked: 403,
  unauthenticated: 401,
  forbidden: 403,
  provider_error: 502,
};

/** Validate query-string params (repeated keys become arrays). */
export function parseQuery<S extends z.ZodType>(url: URL, schema: S): z.infer<S> | Response {
  const raw: Record<string, string | string[]> = {};
  for (const [k, v] of url.searchParams) {
    const prev = raw[k];
    raw[k] = prev === undefined ? v : Array.isArray(prev) ? [...prev, v] : [prev, v];
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success)
    return apiError(
      422,
      'validation_error',
      parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    );
  return parsed.data;
}

/** JSON with a short shared-cache lifetime for public catalogue reads (not per-user data). */
export function publicJson(data: unknown, maxAge = 60) {
  return NextResponse.json(data, {
    headers: {
      'Cache-Control': `public, max-age=0, s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 5}`,
    },
  });
}

/** Map thrown errors to API responses without leaking internals. */
export function handleApiError(err: unknown): Response {
  if (err instanceof DomainError) return apiError(err.status, err.code, err.message);
  if (err instanceof z.ZodError)
    return apiError(
      422,
      'validation_error',
      err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    );
  if (isAuthError(err)) {
    return apiError(
      AUTH_STATUS[err.code] ?? 400,
      err.code,
      undefined,
      err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : undefined,
    );
  }
  logger.error({ err }, 'unhandled API error');
  void reportError(err, { area: 'api' });
  return apiError(500, 'internal_error');
}
