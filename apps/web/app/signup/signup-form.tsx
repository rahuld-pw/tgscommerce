'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useActionState, useState } from 'react';
import { Button, Card, FieldError, Input, Label } from '@gk/ui';
import { requestSignupOtpAction, verifySignupAction, type ActionState } from '@/app/actions/auth';
import type { Messages } from '@gk/i18n';

interface Option {
  value: string;
  label: string;
}

/** Two steps: details + email, then the 6-digit code from the email (D-112). */
export function SignupForm({
  next,
  t,
  schools,
  grades,
  legal,
}: {
  next: string;
  t: Messages['auth'];
  schools: Option[];
  grades: Option[];
  legal: { terms: string; privacy: string };
}) {
  const [round, setRound] = useState(0);
  return (
    <Card className="mx-auto max-w-lg space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold">{t.signupTitle}</h1>
        <p className="text-sm text-ink-500">{t.signupIntro}</p>
      </div>
      <SignupFlow
        key={round}
        next={next}
        t={t}
        schools={schools}
        grades={grades}
        legal={legal}
        restart={() => setRound(round + 1)}
      />
      <p className="border-t border-ink-100 pt-4 text-center text-sm text-ink-700">
        {t.haveAccount}{' '}
        <Link
          href={`/login${next !== '/account' ? `?next=${encodeURIComponent(next)}` : ''}` as Route}
          className="font-semibold text-brand-700 hover:underline"
        >
          {t.loginTitle}
        </Link>
      </p>
    </Card>
  );
}

function SignupFlow({
  next,
  t,
  schools,
  grades,
  legal,
  restart,
}: {
  next: string;
  t: Messages['auth'];
  schools: Option[];
  grades: Option[];
  legal: { terms: string; privacy: string };
  restart: () => void;
}) {
  const [sent, request, requesting] = useActionState<ActionState, FormData>(
    requestSignupOtpAction,
    { step: 'email' },
  );
  const [verified, verify, verifying] = useActionState<ActionState, FormData>(
    verifySignupAction,
    {},
  );
  const d = sent.signup ?? {};

  if (sent.step !== 'otp')
    return (
      <form action={request} className="space-y-4" data-testid="signup-form">
        <div className="space-y-1">
          <Label htmlFor="fullName">{t.fullNameLabel}</Label>
          <Input
            id="fullName"
            name="fullName"
            autoComplete="name"
            required
            minLength={2}
            maxLength={100}
            defaultValue={d.fullName}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="email">{t.emailLabel}</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={sent.email}
          />
        </div>
        <fieldset className="space-y-3 rounded-2xl border border-ink-300/60 bg-ink-100/30 p-4">
          <legend className="px-1 text-sm font-semibold text-ink-900">{t.studentSection}</legend>
          <p className="text-xs text-ink-500">{t.studentHint}</p>
          <div className="space-y-1">
            <Label htmlFor="studentName">{t.studentNameLabel}</Label>
            <Input
              id="studentName"
              name="studentName"
              maxLength={100}
              defaultValue={d.studentName}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="schoolId">{t.schoolLabel}</Label>
              <select
                id="schoolId"
                name="schoolId"
                className="gk-select"
                defaultValue={d.schoolId ?? ''}
              >
                <option value="">{t.chooseSchool}</option>
                {schools.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="grade">{t.gradeLabel}</Label>
              <select id="grade" name="grade" className="gk-select" defaultValue={d.grade ?? ''}>
                <option value="">{t.chooseGrade}</option>
                {grades.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </fieldset>
        <label className="flex items-start gap-2.5 text-sm text-ink-700">
          <input
            type="checkbox"
            name="acceptTerms"
            required
            defaultChecked={d.acceptTerms === 'true' || d.acceptTerms === 'on'}
            className="mt-0.5 size-4 accent-brand-600"
          />
          <span>
            {t.acceptTerms.split(/(\{terms\}|\{privacy\})/).map((part) =>
              part === '{terms}' ? (
                <Link key={part} href="/terms" target="_blank" className="text-brand-700 underline">
                  {legal.terms}
                </Link>
              ) : part === '{privacy}' ? (
                <Link
                  key={part}
                  href="/privacy"
                  target="_blank"
                  className="text-brand-700 underline"
                >
                  {legal.privacy}
                </Link>
              ) : (
                part
              ),
            )}
          </span>
        </label>
        <FieldError id="signup-error">{sent.error}</FieldError>
        <Button type="submit" className="w-full" disabled={requesting}>
          {t.sendSignupCode}
        </Button>
      </form>
    );

  return (
    <form action={verify} className="space-y-4">
      <p className="text-sm text-ink-700" role="status">
        {sent.info}
      </p>
      <input type="hidden" name="email" value={sent.email ?? ''} />
      <input type="hidden" name="next" value={next} />
      {Object.entries(d).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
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
        {t.verifySignup}
      </Button>
      <Button type="button" variant="secondary" size="sm" onClick={restart}>
        {t.useAnotherAddress}
      </Button>
    </form>
  );
}
