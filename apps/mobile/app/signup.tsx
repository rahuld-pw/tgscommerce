import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Button, Chips, ErrorBox, Field, H2, Muted, Notice, Screen } from '../components/ui';
import { api, call, errorText } from '../lib/api';
import { API_BASE_URL } from '../lib/config';
import { format, t } from '../lib/i18n';
import { activeGrades, gradeLabel } from '../lib/logic';
import { useClassLevels } from '../lib/classes';
import { useSession, type AppUser } from '../lib/session';

/**
 * Customer sign-up (D-112): name, email and optionally the first student, then the emailed
 * code. The server creates the account only once the code is verified.
 */
export default function Signup() {
  useClassLevels();
  const { signIn } = useSession();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [studentName, setStudentName] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [grade, setGrade] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [schools, setSchools] = useState<{ id: string; name: string }[]>([]);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .GET('/schools')
      .then((r) => setSchools(r.data?.schools ?? []))
      .catch(() => undefined);
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    run(async () => {
      if (fullName.trim().length < 2) throw new Error(t.auth.invalidName);
      if (!accepted) throw new Error(t.auth.mustAcceptTerms);
      const r = await call(api.POST('/auth/email-otp/request', { body: { email: email.trim() } }));
      setSentTo(r.email);
    });

  const verify = () =>
    run(async () => {
      const r = await call(
        api.POST('/auth/signup', {
          body: {
            email: sentTo!,
            otp: code,
            fullName: fullName.trim(),
            studentName: studentName.trim() || undefined,
            schoolId: schoolId || undefined,
            grade: grade === '' ? undefined : Number(grade),
            acceptTerms: true,
          },
        }),
      );
      await signIn(r.token, r.user as unknown as AppUser);
      if (router.canGoBack()) router.dismissAll();
      router.replace('/');
    });

  const [before, after] = t.auth.acceptTerms.split('{terms}');
  const [mid, end] = (after ?? '').split('{privacy}');
  const link = (label: string, path: string) => (
    <Text
      className="font-semibold text-brand-700 underline"
      onPress={() => void Linking.openURL(`${API_BASE_URL}${path}`)}
    >
      {label}
    </Text>
  );

  return (
    <Screen>
      <H2>{t.auth.signupTitle}</H2>
      {error ? <ErrorBox message={error} /> : null}
      {sentTo ? (
        <View className="gap-3">
          <Notice message={format(t.auth.emailOtpSent, { email: sentTo })} />
          <Field
            label={t.auth.otpLabel}
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoFocus
          />
          <Button
            title={t.auth.verifySignup}
            busy={busy}
            disabled={code.length !== 6}
            onPress={() => verify()}
          />
          <Button
            title={t.auth.useAnotherAddress}
            variant="ghost"
            onPress={() => {
              setSentTo(null);
              setCode('');
            }}
          />
        </View>
      ) : (
        <View className="gap-3">
          <Muted>{t.auth.signupIntro}</Muted>
          <Field
            label={t.auth.fullNameLabel}
            value={fullName}
            onChangeText={setFullName}
            autoComplete="name"
          />
          <Field
            label={t.auth.emailLabel}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          <View className="gap-2 rounded-xl border border-ink-300 p-3">
            <Text className="font-semibold text-ink-900">{t.auth.studentSection}</Text>
            <Muted>{t.auth.studentHint}</Muted>
            <Field
              label={t.auth.studentNameLabel}
              value={studentName}
              onChangeText={setStudentName}
            />
            {schools.length > 0 ? (
              <>
                <Text className="text-sm font-medium text-ink-700">{t.auth.schoolLabel}</Text>
                <Chips
                  options={[
                    { value: '', label: t.auth.chooseSchool },
                    ...schools.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                  value={schoolId}
                  onChange={setSchoolId}
                />
              </>
            ) : null}
            <Text className="text-sm font-medium text-ink-700">{t.auth.gradeLabel}</Text>
            <Chips
              options={[
                { value: '', label: t.auth.chooseGrade },
                ...activeGrades().map((g) => ({ value: String(g), label: gradeLabel(g) })),
              ]}
              value={grade}
              onChange={setGrade}
            />
          </View>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: accepted }}
            onPress={() => setAccepted((a) => !a)}
            className="flex-row items-start gap-2"
            testID="accept-terms"
          >
            <Text
              className={`h-5 w-5 rounded border text-center ${accepted ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-300'}`}
            >
              {accepted ? '✓' : ' '}
            </Text>
            <Text className="flex-1 text-sm text-ink-700">
              {before}
              {link(t.content.policyTitles.terms, '/terms')}
              {mid}
              {link(t.content.policyTitles.privacy, '/privacy')}
              {end}
            </Text>
          </Pressable>
          <Button title={t.auth.sendSignupCode} busy={busy} onPress={() => send()} />
        </View>
      )}
      <Button
        title={`${t.auth.haveAccount} ${t.nav.login}`}
        variant="ghost"
        onPress={() => router.replace('/login')}
      />
    </Screen>
  );
}
