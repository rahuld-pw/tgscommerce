import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import {
  Button,
  Chips,
  ErrorBox,
  Field,
  GradientPanel,
  Icon,
  Muted,
  Notice,
  Screen,
} from '../components/ui';
import { useBrand } from '../lib/brand';
import { api, call, errorText } from '../lib/api';
import { format, t } from '../lib/i18n';
import { availableModes, tenDigitPhone } from '../lib/logic';
import { useSession, type AppUser } from '../lib/session';

export default function Login() {
  const brand = useBrand();
  const { signIn } = useSession();
  const [tab, setTab] = useState<'customer' | 'email' | 'staff'>('customer');
  const [methods, setMethods] = useState<'phone' | 'email' | 'both'>('both');
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [emailSentTo, setEmailSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [otp, setOtp] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  // Which customer logins the server offers (phone, email or both).
  useEffect(() => {
    api
      .GET('/auth/methods')
      .then((r) => {
        const m = r.data?.customer;
        if (!m) return;
        setMethods(m);
        if (m === 'email') setTab('email');
      })
      .catch(() => undefined);
  }, []);

  const finish = async (r: { token: string; user: unknown }) => {
    const u = r.user as AppUser;
    await signIn(r.token, u);
    // Shoppers go back to where they were (cart, checkout); staff open their mode.
    if (availableModes(u.roles).length === 1 && router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <Screen>
      <GradientPanel>
        <View className="gap-2">
          <View className="h-12 w-12 items-center justify-center rounded-2xl bg-white/25">
            <Icon name="sparkles" size={24} color="#ffffff" />
          </View>
          <Text className="text-2xl font-extrabold text-white">
            {format(t.mobile.login.welcome, { shop: brand.shopName })}
          </Text>
          <Text className="text-sm text-white/90">{t.mobile.login.perks}</Text>
        </View>
      </GradientPanel>
      <Chips
        options={[
          ...(methods !== 'email'
            ? [{ value: 'customer' as const, label: t.mobile.login.customer }]
            : []),
          ...(methods !== 'phone'
            ? [{ value: 'email' as const, label: t.mobile.login.email }]
            : []),
          { value: 'staff' as const, label: t.auth.staffLogin },
        ]}
        value={tab}
        onChange={(v) => {
          setTab(v);
          setError(null);
        }}
      />
      {error ? <ErrorBox message={error} /> : null}
      {tab === 'customer' ? (
        sentTo ? (
          <View className="gap-3">
            <Notice message={format(t.auth.otpSent, { phone: sentTo })} />
            <Field
              label={t.auth.otpLabel}
              value={otp}
              onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="sms-otp"
              autoFocus
            />
            <Button
              title={t.auth.verify}
              busy={busy}
              disabled={otp.length !== 6}
              onPress={() =>
                void run(async () =>
                  finish(
                    await call(api.POST('/auth/otp/verify', { body: { phone: sentTo, otp } })),
                  ),
                )
              }
            />
            <Button
              title={t.mobile.login.changeNumber}
              variant="ghost"
              onPress={() => {
                setSentTo(null);
                setOtp('');
              }}
            />
          </View>
        ) : (
          <View className="gap-3">
            <Muted>{t.mobile.login.intro}</Muted>
            <Field
              label={t.auth.phoneLabel}
              hint={t.auth.phoneHint}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              autoComplete="tel"
            />
            <Button
              title={t.auth.sendOtp}
              busy={busy}
              onPress={() =>
                void run(async () => {
                  const p = tenDigitPhone(phone);
                  if (!p) throw new Error(t.auth.invalidPhone);
                  const r = await call(api.POST('/auth/otp/request', { body: { phone: p } }));
                  setSentTo(r.phone);
                })
              }
            />
          </View>
        )
      ) : tab === 'email' ? (
        emailSentTo ? (
          <View className="gap-3">
            <Notice message={format(t.auth.emailOtpSent, { email: emailSentTo })} />
            <Field
              label={t.auth.otpLabel}
              value={code}
              onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoFocus
            />
            <Button
              title={t.auth.verify}
              busy={busy}
              disabled={code.length !== 6}
              onPress={() =>
                void run(async () =>
                  finish(
                    await call(
                      api.POST('/auth/email-otp/verify', {
                        body: { email: emailSentTo, otp: code },
                      }),
                    ),
                  ),
                )
              }
            />
            <Button
              title={t.auth.useAnotherAddress}
              variant="ghost"
              onPress={() => {
                setEmailSentTo(null);
                setCode('');
              }}
            />
          </View>
        ) : (
          <View className="gap-3">
            <Muted>{t.mobile.login.introEmail}</Muted>
            <Field
              label={t.auth.emailLabel}
              icon="mail-outline"
              hint={t.auth.emailHint}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
            />
            <Button
              title={t.auth.sendOtp}
              busy={busy}
              onPress={() =>
                void run(async () => {
                  const r = await call(
                    api.POST('/auth/email-otp/request', { body: { email: email.trim() } }),
                  );
                  setEmailSentTo(r.email);
                })
              }
            />
          </View>
        )
      ) : (
        <View className="gap-3">
          <Muted>{t.mobile.login.staffHint}</Muted>
          <Field
            label={t.auth.emailLabel}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          <Field
            label={t.auth.passwordLabel}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="password"
          />
          <Button
            title={t.auth.signIn}
            busy={busy}
            onPress={() =>
              void run(async () =>
                finish(
                  await call(
                    api.POST('/auth/password', { body: { email: email.trim(), password } }),
                  ),
                ),
              )
            }
          />
        </View>
      )}
      {tab !== 'staff' ? (
        <Button
          title={`${t.auth.newHere} ${t.auth.createAccount}`}
          variant="ghost"
          onPress={() => router.replace('/signup')}
        />
      ) : null}
      <Text className="text-xs text-ink-500">{t.app.tagline}</Text>
    </Screen>
  );
}
