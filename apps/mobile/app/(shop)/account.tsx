import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { ModeSwitcher } from '../../components/mode-switcher';
import { PreferencesCard } from '../../components/preferences';
import { Button, Card, H2, Muted, Notice, Screen } from '../../components/ui';
import { format, t } from '../../lib/i18n';
import { registerPush } from '../../lib/push';
import { useSession } from '../../lib/session';

export default function Account() {
  const { user, signOut } = useSession();
  const [push, setPush] = useState<string | null>(null);
  return (
    <Screen>
      {user ? (
        <>
          <Card>
            <H2>
              {format(t.mobile.account.signedInAs, {
                name: user.fullName ?? user.phone ?? user.email ?? '',
              })}
            </H2>
            {user.phone ? <Muted>{user.phone}</Muted> : null}
          </Card>
          <Card>
            <H2>{t.mobile.growth.family}</H2>
            <Button
              testID="account-rewards"
              title={t.growth.rewards.title}
              variant="secondary"
              onPress={() => router.push('/rewards')}
            />
            <Button
              title={t.growth.children.title}
              variant="secondary"
              onPress={() => router.push('/children')}
            />
            <Button
              title={t.growth.preorders.title}
              variant="secondary"
              onPress={() => router.push('/preorders')}
            />
          </Card>
          <Button
            title={t.mobile.account.addresses}
            variant="secondary"
            onPress={() => router.push('/addresses')}
          />
          <Card>
            <H2>{t.mobile.account.notifications}</H2>
            {push ? <Notice message={push} /> : null}
            <Button
              title={t.mobile.account.enableNotifications}
              variant="secondary"
              onPress={() =>
                void registerPush()
                  .then((r) =>
                    setPush(
                      r === 'registered'
                        ? t.mobile.account.notificationsOn
                        : r === 'denied'
                          ? t.mobile.account.notificationsDenied
                          : t.mobile.account.notificationsUnsupported,
                    ),
                  )
                  .catch((e: Error) => setPush(e.message))
              }
            />
          </Card>
          <PreferencesCard />
          <ModeSwitcher />
          <Button title={t.nav.logout} variant="secondary" onPress={() => void signOut()} />
        </>
      ) : (
        <>
          <Muted>{t.mobile.account.guest}</Muted>
          <Button title={t.nav.login} onPress={() => router.push('/login')} />
        </>
      )}
      <Muted>
        {format(t.mobile.account.version, { version: Constants.expoConfig?.version ?? '' })}
      </Muted>
    </Screen>
  );
}
