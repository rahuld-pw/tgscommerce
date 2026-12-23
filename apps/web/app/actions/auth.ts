'use server';

import { redirect } from 'next/navigation';
import { isAuthError } from '@gk/auth';
import { completeSignup } from '@gk/core';
import { signupDetailsSchema } from '@gk/validators';
import { phoneLoginOn } from '@/server/services';
import {
  authService,
  clearSessionCookie,
  clientInfo,
  sessionToken,
  setSessionCookie,
} from '@/server/auth';
import { mergeCartAfterLogin } from '@/server/cart';
import { claimReferral } from '@/server/referral';
import { db } from '@/server/db';
import { t } from '@/lib/i18n';

export interface ActionState {
  step?: 'phone' | 'email' | 'otp';
  phone?: string;
  email?: string;
  error?: string;
  info?: string;
  /** Sign-up fields carried from the first step to the code step (checked again there). */
  signup?: Record<string, string>;
}

const messageFor = (err: unknown): string => {
  if (isAuthError(err)) {
    switch (err.code) {
      case 'invalid_phone':
        return t.auth.invalidPhone;
      case 'invalid_email':
        return t.auth.invalidEmail;
      case 'provider_error':
        return t.auth.codeNotSent;
      case 'invalid_otp':
        return t.auth.invalidOtp;
      case 'invalid_credentials':
        return t.auth.invalidCredentials;
      case 'rate_limited':
        return t.auth.tooManyAttempts;
      case 'blocked':
        return t.auth.forbidden;
      default:
        return t.common.error;
    }
  }
  return t.common.error;
};

/** Only allow same-site relative redirects. */
const safeNext = (next: FormDataEntryValue | null) =>
  typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/account';

export async function requestOtpAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  // Phone codes are off until SMS is linked (D-166).
  if (!(await phoneLoginOn())) return { step: 'email', error: t.auth.phoneLoginOff };
  try {
    const { phone } = await authService().requestOtp(
      String(form.get('phone') ?? ''),
      await clientInfo(),
    );
    return { step: 'otp', phone, info: t.auth.otpSent.replace('{phone}', phone) };
  } catch (err) {
    return { step: 'phone', error: messageFor(err) };
  }
}

export async function verifyOtpAction(prev: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const phone = String(form.get('phone') ?? prev.phone ?? '');
    const session = await authService().verifyOtp(phone, String(form.get('otp') ?? ''), {
      ...(await clientInfo()),
      client: 'web',
    });
    await setSessionCookie(session.token, session.expiresAt);
    await mergeCartAfterLogin(session.user.userId);
    await claimReferral(session.user.userId);
    target = safeNext(form.get('next'));
  } catch (err) {
    return { ...prev, step: 'otp', error: messageFor(err) };
  }
  redirect(target as never);
}

export async function requestEmailOtpAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  try {
    const { email } = await authService().requestEmailOtp(
      String(form.get('email') ?? ''),
      await clientInfo(),
    );
    return { step: 'otp', email, info: t.auth.emailOtpSent.replace('{email}', email) };
  } catch (err) {
    return { step: 'email', error: messageFor(err) };
  }
}

export async function verifyEmailOtpAction(
  prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  let target: string;
  try {
    const email = String(form.get('email') ?? prev.email ?? '');
    const session = await authService().verifyEmailOtp(email, String(form.get('otp') ?? ''), {
      ...(await clientInfo()),
      client: 'web',
    });
    await setSessionCookie(session.token, session.expiresAt);
    await mergeCartAfterLogin(session.user.userId);
    await claimReferral(session.user.userId);
    target = safeNext(form.get('next'));
  } catch (err) {
    return { ...prev, step: 'otp', error: messageFor(err) };
  }
  redirect(target as never);
}

export async function passwordLoginAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  let target: string;
  try {
    const session = await authService().loginWithPassword(
      String(form.get('email') ?? ''),
      String(form.get('password') ?? ''),
      {
        ...(await clientInfo()),
        client: 'web',
      },
    );
    await setSessionCookie(session.token, session.expiresAt);
    target = safeNext(form.get('next'));
  } catch (err) {
    return { error: messageFor(err) };
  }
  redirect(target as never);
}

export async function logoutAction(): Promise<void> {
  await authService().logout(await sessionToken());
  await clearSessionCookie();
  redirect('/');
}

const SIGNUP_FIELDS = ['fullName', 'studentName', 'schoolId', 'grade', 'acceptTerms'] as const;

function readSignup(form: FormData) {
  const raw = Object.fromEntries(
    SIGNUP_FIELDS.map((k) => [k, String(form.get(k) ?? '').trim()]),
  ) as Record<(typeof SIGNUP_FIELDS)[number], string>;
  const parsed = signupDetailsSchema.safeParse({
    ...raw,
    grade: raw.grade === '' ? undefined : raw.grade,
    acceptTerms: raw.acceptTerms === 'on' || raw.acceptTerms === 'true',
  });
  return { raw, parsed };
}

/** Sign-up step 1: check the details, then email a code (the email is the account, D-112). */
export async function requestSignupOtpAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { raw, parsed } = readSignup(form);
  const email = String(form.get('email') ?? '');
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return {
      step: 'email',
      email,
      signup: raw,
      error:
        field === 'acceptTerms'
          ? t.auth.mustAcceptTerms
          : field === 'fullName'
            ? t.auth.invalidName
            : t.common.error,
    };
  }
  try {
    const sent = await authService().requestEmailOtp(email, await clientInfo());
    return {
      step: 'otp',
      email: sent.email,
      signup: { ...raw, acceptTerms: 'true' },
      info: t.auth.emailOtpSent.replace('{email}', sent.email),
    };
  } catch (err) {
    return { step: 'email', email, signup: raw, error: messageFor(err) };
  }
}

/** Sign-up step 2: verify the code, sign in, and save the name and student details. */
export async function verifySignupAction(prev: ActionState, form: FormData): Promise<ActionState> {
  let target: string;
  try {
    const { parsed } = readSignup(form);
    if (!parsed.success) return { ...prev, step: 'email', error: t.auth.mustAcceptTerms };
    const email = String(form.get('email') ?? prev.email ?? '');
    const info = await clientInfo();
    const session = await authService().verifyEmailOtp(email, String(form.get('otp') ?? ''), {
      ...info,
      client: 'web',
    });
    await completeSignup(db(), session.user.userId, parsed.data, info);
    await setSessionCookie(session.token, session.expiresAt);
    await mergeCartAfterLogin(session.user.userId);
    await claimReferral(session.user.userId);
    target = safeNext(form.get('next'));
  } catch (err) {
    return { ...prev, step: 'otp', error: messageFor(err) };
  }
  redirect(target as never);
}
