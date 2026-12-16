import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Chips, ErrorBox, Field, Muted, Notice, Screen } from '../components/ui';
import { api, call, errorText } from '../lib/api';
import { format, t } from '../lib/i18n';
import { availableModes, tenDigitPhone } from '../lib/logic';
import { useSession, type AppUser } from '../lib/session';

export default function Login() {
  const { signIn } = useSession();
  const [tab, setTab] = useState<'customer' | 'staff'>('customer');
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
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

  const finish = async (r: { token: string; user: unknown }) => {
    const u = r.user as AppUser;
    await signIn(r.token, u);
    // Shoppers go back to where they were (cart, checkout); staff open their mode.
    if (availableModes(u.roles).length === 1 && router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <Screen>
      <Chips
        options={[
          { value: 'customer', label: t.mobile.login.customer },
          { value: 'staff', label: t.auth.staffLogin },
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
      <Text className="text-xs text-ink-500">{t.app.tagline}</Text>
    </Screen>
  );
}
