'use client';

import { useActionState, useState } from 'react';
import { Button, Card, CardTitle, FieldError, Input, Label } from '@gk/ui';
import {
  passwordLoginAction,
  requestOtpAction,
  verifyOtpAction,
  type ActionState,
} from '@/app/actions/auth';
import type { Messages } from '@gk/i18n';

export function LoginForm({ next, t }: { next: string; t: Messages['auth'] }) {
  const [mode, setMode] = useState<'phone' | 'staff'>('phone');
  const [otpState, requestOtp, requesting] = useActionState<ActionState, FormData>(
    requestOtpAction,
    { step: 'phone' },
  );
  const [verifyState, verifyOtp, verifying] = useActionState<ActionState, FormData>(
    verifyOtpAction,
    {},
  );
  const [pwState, passwordLogin, signingIn] = useActionState<ActionState, FormData>(
    passwordLoginAction,
    {},
  );

  const onOtpStep = otpState.step === 'otp';
  const phone = otpState.phone ?? '';

  return (
    <Card className="mx-auto max-w-md space-y-6">
      <div className="flex gap-2" role="tablist" aria-label="Login method">
        <Button
          role="tab"
          aria-selected={mode === 'phone'}
          variant={mode === 'phone' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setMode('phone')}
        >
          {t.phoneLabel}
        </Button>
        <Button
          role="tab"
          aria-selected={mode === 'staff'}
          variant={mode === 'staff' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setMode('staff')}
        >
          {t.staffLogin}
        </Button>
      </div>

      {mode === 'phone' && !onOtpStep && (
        <form action={requestOtp} className="space-y-4">
          <CardTitle>{t.phoneLabel}</CardTitle>
          <div className="space-y-1">
            <Label htmlFor="phone">{t.phoneLabel}</Label>
            <Input
              id="phone"
              name="phone"
              inputMode="tel"
              autoComplete="tel-national"
              required
              placeholder="98765 43210"
              aria-describedby="phone-hint phone-error"
              aria-invalid={!!otpState.error}
            />
            <p id="phone-hint" className="text-xs text-ink-500">
              {t.phoneHint}
            </p>
            <FieldError id="phone-error">{otpState.error}</FieldError>
          </div>
          <Button type="submit" className="w-full" disabled={requesting}>
            {t.sendOtp}
          </Button>
        </form>
      )}

      {mode === 'phone' && onOtpStep && (
        <form action={verifyOtp} className="space-y-4">
          <p className="text-sm text-ink-700" role="status">
            {otpState.info}
          </p>
          <input type="hidden" name="phone" value={phone} />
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
              aria-invalid={!!verifyState.error}
            />
            <FieldError id="otp-error">{verifyState.error}</FieldError>
          </div>
          <Button type="submit" className="w-full" disabled={verifying}>
            {t.verify}
          </Button>
        </form>
      )}

      {mode === 'staff' && (
        <form action={passwordLogin} className="space-y-4">
          <CardTitle>{t.staffLogin}</CardTitle>
          <input type="hidden" name="next" value={next} />
          <div className="space-y-1">
            <Label htmlFor="email">{t.emailLabel}</Label>
            <Input id="email" name="email" type="email" autoComplete="username" required />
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
              aria-invalid={!!pwState.error}
            />
            <FieldError id="pw-error">{pwState.error}</FieldError>
          </div>
          <Button type="submit" className="w-full" disabled={signingIn}>
            {t.signIn}
          </Button>
        </form>
      )}
    </Card>
  );
}
