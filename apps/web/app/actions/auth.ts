'use server';

import { redirect } from 'next/navigation';
import { isAuthError } from '@gk/auth';
import {
  authService,
  clearSessionCookie,
  clientInfo,
  sessionToken,
  setSessionCookie,
} from '@/server/auth';
import { mergeCartAfterLogin } from '@/server/cart';
import { t } from '@/lib/i18n';

export interface ActionState {
  step?: 'phone' | 'email' | 'otp';
  phone?: string;
  email?: string;
  error?: string;
  info?: string;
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
