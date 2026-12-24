import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { ModeSwitcher } from '../../components/mode-switcher';
import { PreferencesCard } from '../../components/preferences';
import {
  ActionTile,
  Button,
  GradientPanel,
  Icon,
  Muted,
  Notice,
  SectionHeader,
  Screen,
} from '../../components/ui';
import { format, t } from '../../lib/i18n';
import { registerPush } from '../../lib/push';
import { useSession } from '../../lib/session';
import { TILE_TONES } from '../../lib/themes';

/** Two letters for the avatar, from the name, else the e-mail or the last phone digits. */
function initials(name: string | null, fallback: string): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length)
    return parts
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join('');
  return (
    fallback
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(-2)
      .toUpperCase() || '★'
  );
}

export default function Account() {
  const { user, signOut } = useSession();
  const [push, setPush] = useState<string | null>(null);
  const enablePush = () =>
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
      .catch((e: Error) => setPush(e.message));

  return (
    <Screen>
      {user ? (
        <>
          <GradientPanel theme="accent">
            <View className="flex-row items-center gap-4">
              <View className="h-16 w-16 items-center justify-center rounded-full bg-white/25">
                <Text className="text-2xl font-extrabold text-white">
                  {initials(user.fullName, user.email ?? user.phone ?? '')}
                </Text>
              </View>
              <View className="flex-1">
                <Text numberOfLines={1} className="text-lg font-extrabold text-white">
                  {format(t.mobile.account.signedInAs, {
                    name: user.fullName ?? user.phone ?? user.email ?? '',
                  })}
                </Text>
                {user.phone ? <Text className="text-sm text-white/85">{user.phone}</Text> : null}
                {user.email && user.email !== user.fullName ? (
                  <Text numberOfLines={1} className="text-sm text-white/85">
                    {user.email}
                  </Text>
                ) : null}
              </View>
            </View>
          </GradientPanel>

          <SectionHeader title={t.mobile.growth.family} />
          <ActionTile
            testID="account-rewards"
            icon="gift"
            title={t.growth.rewards.title}
            subtitle={t.growth.rewards.refer}
            tone={TILE_TONES[4]}
            onPress={() => router.push('/rewards')}
          />
          <ActionTile
            icon="people"
            title={t.growth.children.title}
            tone={TILE_TONES[1]}
            onPress={() => router.push('/children')}
          />
          <ActionTile
            testID="account-wishlist"
            icon="heart"
            title={t.wishlist.title}
            tone={TILE_TONES[2]}
            onPress={() => router.push('/wishlist')}
          />
          <ActionTile
            icon="time"
            title={t.growth.preorders.title}
            tone={TILE_TONES[5]}
            onPress={() => router.push('/preorders')}
          />
          <ActionTile
            icon="library"
            title={t.growth.booklists.shopTitle}
            tone={TILE_TONES[0]}
            onPress={() => router.push('/booklists')}
          />

          <SectionHeader title={t.mobile.account.title} />
          <ActionTile
            icon="location"
            title={t.mobile.account.addresses}
            tone={TILE_TONES[2]}
            onPress={() => router.push('/addresses')}
          />
          <ActionTile
            icon="notifications"
            title={t.mobile.account.enableNotifications}
            subtitle={t.mobile.account.notifications}
            tone={TILE_TONES[3]}
            onPress={enablePush}
          />
          {push ? <Notice message={push} /> : null}
          <PreferencesCard />
          <ModeSwitcher />
          <Button
            title={t.nav.logout}
            icon="log-out-outline"
            variant="secondary"
            onPress={() => signOut()}
          />
        </>
      ) : (
        <>
          <GradientPanel>
            <View className="items-start gap-2">
              <Icon name="person-circle" size={44} color="#ffffff" />
              <Text className="text-xl font-extrabold text-white">{t.mobile.home.helloGuest}</Text>
              <Text className="text-sm text-white/90">{t.mobile.account.guest}</Text>
            </View>
          </GradientPanel>
          <Button title={t.nav.login} icon="log-in-outline" onPress={() => router.push('/login')} />
          <ActionTile
            icon="library"
            title={t.growth.booklists.shopTitle}
            tone={TILE_TONES[0]}
            onPress={() => router.push('/booklists')}
          />
        </>
      )}
      <View className="items-center pt-2">
        <Muted>
          {format(t.mobile.account.version, { version: Constants.expoConfig?.version ?? '' })}
        </Muted>
      </View>
    </Screen>
  );
}
