import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { api, call, errorText, type Schemas } from '../lib/api';
import { t } from '../lib/i18n';
import { Card, H2, Muted, Notice } from './ui';

type Prefs = Schemas['NotificationPreferences'];
type Key = 'whatsapp' | 'email' | 'push' | 'marketing';

/** The customer's notification choices; each switch saves at once (server owns the state). */
export function PreferencesCard() {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    call(api.GET('/me/preferences'))
      .then((r) => setPrefs(r.preferences))
      .catch((e: unknown) => setError(errorText(e)));
  }, []);
  const toggle = (key: Key, value: boolean) => {
    if (!prefs) return;
    setPrefs({ ...prefs, [key]: value });
    call(api.PATCH('/me/preferences', { body: { [key]: value } }))
      .then((r) => {
        setPrefs(r.preferences);
        setError(null);
      })
      .catch((e: unknown) => {
        setPrefs(prefs);
        setError(errorText(e));
      });
  };
  const rows: [Key, string][] = [
    ['whatsapp', t.preferences.whatsapp],
    ['email', t.preferences.email],
    ['push', t.preferences.push],
    ['marketing', t.preferences.marketing],
  ];
  return (
    <Card testID="preferences">
      <H2>{t.preferences.title}</H2>
      <Muted>{t.preferences.intro}</Muted>
      {error ? <Notice message={error} /> : null}
      {prefs
        ? rows.map(([key, label]) => (
            <View key={key} className="flex-row items-center justify-between py-1">
              <Text className="flex-1 pr-3 text-ink-900">{label}</Text>
              <Switch
                value={prefs[key]}
                onValueChange={(v) => toggle(key, v)}
                accessibilityLabel={label}
              />
            </View>
          ))
        : null}
      {prefs && !prefs.hasEmail ? <Muted>{t.preferences.emailMissing}</Muted> : null}
    </Card>
  );
}
