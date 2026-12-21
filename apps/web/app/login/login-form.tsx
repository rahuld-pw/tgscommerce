'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useActionState, useState } from 'react';
import { Button, Card, CardTitle, FieldError, Input, Label } from '@gk/ui';
import {
  passwordLoginAction,
  requestEmailOtpAction,
  requestOtpAction,
  verifyEmailOtpAction,
  verifyOtpAction,
  type ActionState,
} from '@/app/actions/auth';
import type { Messages } from '@gk/i18n';

export type CustomerLogin = 'phone' | 'email' | 'both';
type Mode = 'phone' | 'email';

export function LoginForm({
  next,
  t,
  methods,
}: {
  next: string;
  t: Messages['auth'];
  methods: CustomerLogin;
}) {
  const tabs: Mode[] = [
    ...(methods !== 'email' ? (['phone'] as const) : []),
    ...(methods !== 'phone' ? (['email'] as const) : []),
  ];
  const [mode, setMode] = useState<Mode>(tabs[0]!);
  // Changing the key remounts a flow, which resets its form state ("use a different email").
  const [round, setRound] = useState(0);
  const label = (m: Mode) => (m === 'phone' ? t.phoneLabel : t.emailTab);
  const signupHref = `/signup${next !== '/account' ? `?next=${encodeURIComponent(next)}` : ''}`;

  return (
    <Card className="mx-auto max-w-md space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold">{t.loginTitle}</h1>
        <p className="text-sm text-ink-500">{t.loginIntro}</p>
      </div>
      {tabs.length > 1 && (
        <div className="flex gap-2" role="tablist" aria-label="Login method">
          {tabs.map((m) => (
            <Button
              key={m}
              role="tab"
              aria-selected={mode === m}
              variant={mode === m ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setMode(m)}
            >
              {label(m)}
            </Button>
          ))}
        </div>
      )}

      {mode === 'phone' && (
        <OtpFlow
          key={`phone-${round}`}
          kind="phone"
          next={next}
          t={t}
          restart={() => setRound(round + 1)}
        />
      )}
      {mode === 'email' && (
        <OtpFlow
          key={`email-${round}`}
          kind="email"
          next={next}
          t={t}
          restart={() => setRound(round + 1)}
        />
      )}
      <p className="border-t border-ink-100 pt-4 text-center text-sm text-ink-700">
        {t.newHere}{' '}
        <Link href={signupHref as Route} className="font-semibold text-brand-700 hover:underline">
          {t.createAccount}
        </Link>
      </p>
    </Card>
  );
}

function OtpFlow({
  kind,
  next,
  t,
  restart,
}: {
  kind: 'phone' | 'email';
  next: string;
  t: Messages['auth'];
  restart: () => void;
}) {
  const [sent, request, requesting] = useActionState<ActionState, FormData>(
    kind === 'phone' ? requestOtpAction : requestEmailOtpAction,
    { step: kind },
  );
  const [verified, verify, verifying] = useActionState<ActionState, FormData>(
    kind === 'phone' ? verifyOtpAction : verifyEmailOtpAction,
    {},
  );

  if (sent.step !== 'otp')
    return (
      <form action={request} className="space-y-4">
        <CardTitle>{kind === 'phone' ? t.phoneLabel : t.emailLabel}</CardTitle>
        <div className="space-y-1">
          <Label htmlFor={kind}>{kind === 'phone' ? t.phoneLabel : t.emailLabel}</Label>
          {kind === 'phone' ? (
            <Input
              id="phone"
              name="phone"
              inputMode="tel"
              autoComplete="tel-national"
              required
              placeholder="98765 43210"
              aria-describedby="phone-hint phone-error"
              aria-invalid={!!sent.error}
            />
          ) : (
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              aria-describedby="email-hint email-error"
              aria-invalid={!!sent.error}
            />
          )}
          <p id={`${kind}-hint`} className="text-xs text-ink-500">
            {kind === 'phone' ? t.phoneHint : t.emailHint}
          </p>
          <FieldError id={`${kind}-error`}>{sent.error}</FieldError>
        </div>
        <Button type="submit" className="w-full" disabled={requesting}>
          {t.sendOtp}
        </Button>
      </form>
    );

  return (
    <form action={verify} className="space-y-4">
      <p className="text-sm text-ink-700" role="status">
        {sent.info}
      </p>
      {kind === 'phone' ? (
        <input type="hidden" name="phone" value={sent.phone ?? ''} />
      ) : (
        <input type="hidden" name="email" value={sent.email ?? ''} />
      )}
      <input type="hidden" name="next" value={next} />
      <div className="space-y-1">
        <Label htmlFor="otp">{t.otpLabel}</Label>
        <Input
          id="otp"
          name="otp"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          aria-describedby="otp-error"
          aria-invalid={!!verified.error}
        />
        <FieldError id="otp-error">{verified.error}</FieldError>
      </div>
      <Button type="submit" className="w-full" disabled={verifying}>
        {t.verify}
      </Button>
      <Button type="button" variant="secondary" size="sm" onClick={restart}>
        {kind === 'phone' ? t.useAnotherNumber : t.useAnotherAddress}
      </Button>
    </form>
  );
}

export function StaffForm({ next, t }: { next: string; t: Messages['auth'] }) {
  const [state, login, signingIn] = useActionState<ActionState, FormData>(passwordLoginAction, {});
  return (
    <form action={login} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <div className="space-y-1">
        <Label htmlFor="staff-email">{t.emailLabel}</Label>
        <Input id="staff-email" name="email" type="email" autoComplete="username" required />
      </div>
      <div className="space-y-1">
        <Label htmlFor="password">{t.passwordLabel}</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-describedby="pw-error"
          aria-invalid={!!state.error}
        />
        <FieldError id="pw-error">{state.error}</FieldError>
      </div>
      <Button type="submit" className="w-full" disabled={signingIn}>
        {t.signIn}
      </Button>
    </form>
  );
}
