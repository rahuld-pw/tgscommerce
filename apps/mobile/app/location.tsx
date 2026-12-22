import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Body, Button, Card, ErrorBox, Field, H2, Loading, Muted, Screen } from '../components/ui';
import { errorText } from '../lib/api';
import { format, t } from '../lib/i18n';
import { LocationProblem, type ShopMode, useLocation } from '../lib/location';

/** Delivery or pickup (D-120): mirrors the web location dialog. */
function ModeChoice() {
  const { pincode, city, mode, setMode, stores } = useLocation();
  if (!pincode) return null;
  const place = city ?? pincode;
  const noStores = stores !== null && stores.length === 0;
  const option = (value: ShopMode, title: string, hint: string, disabled = false) => {
    const on = mode === value;
    return (
      <Pressable
        testID={`mode-${value}`}
        accessibilityRole="radio"
        accessibilityState={{ checked: on, disabled }}
        disabled={disabled}
        onPress={() => void setMode(value)}
        className={`flex-1 gap-1 rounded-2xl border p-3 ${
          on ? 'border-brand-600 bg-brand-50' : 'border-ink-300 bg-surface'
        } ${disabled ? 'opacity-50' : ''}`}
      >
        <Text className={`font-semibold ${on ? 'text-brand-700' : 'text-ink-900'}`}>{title}</Text>
        <Text className="text-xs text-ink-500">{hint}</Text>
      </Pressable>
    );
  };
  return (
    <View className="gap-3">
      <Card testID="location-selected">
        <Muted>{t.location.selected}</Muted>
        <H2>{format(t.location.cityPincode, { city: city ?? '', pincode })}</H2>
      </Card>
      <H2>{t.location.howTitle}</H2>
      <View className="flex-row gap-2">
        {option('delivery', t.location.modeDelivery, t.location.modeDeliveryHint)}
        {option(
          'pickup',
          t.location.modePickup,
          format(t.location.modePickupHint, { city: place }),
          noStores,
        )}
      </View>
      {stores === null ? <Loading /> : null}
      {noStores ? <Muted>{format(t.location.noStores, { city: place })}</Muted> : null}
      {stores && stores.length > 0 ? (
        <View testID="pickup-stores" className="gap-2">
          <H2>{format(t.location.storesTitle, { city: place })}</H2>
          {stores.map((s) => (
            <Card key={s.locationId}>
              <Text className="font-semibold text-ink-900">{s.schoolName ?? s.name}</Text>
              <Body>{`${s.addressLine}, ${s.city} ${s.pincode}`}</Body>
              {s.phone ? (
                <Pressable onPress={() => void Linking.openURL(`tel:${s.phone}`)}>
                  <Text className="text-sm text-brand-700">{`${t.cart.storePhone} ${s.phone}`}</Text>
                </Pressable>
              ) : null}
            </Card>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export default function LocationScreen() {
  const loc = useLocation();
  const [pincode, setPincode] = useState(loc.pincode ?? '');
  const [busy, setBusy] = useState<'gps' | 'pin' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: 'gps' | 'pin', fn: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
      // Stay so the shopper can pick delivery or pickup for the new place (D-120).
    } catch (e) {
      setError(
        e instanceof LocationProblem
          ? e.kind === 'denied'
            ? t.location.denied
            : t.location.unavailable
          : (e as { code?: string }).code === 'not_found'
            ? t.location.unknownPincode
            : errorText(e),
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <Muted>{t.location.intro}</Muted>
      {error ? <ErrorBox message={error} /> : null}
      <Button
        title={busy === 'gps' ? t.location.locating : t.location.useCurrent}
        busy={busy === 'gps'}
        variant="secondary"
        onPress={() => void run('gps', loc.useCurrent)}
      />
      <Field
        label={t.location.pincodeLabel}
        hint={t.location.pincodeHint}
        value={pincode}
        onChangeText={(v) => setPincode(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
      />
      <Button
        title={t.location.apply}
        busy={busy === 'pin'}
        disabled={pincode.length !== 6}
        onPress={() => void run('pin', () => loc.setPincode(pincode))}
      />
      <ModeChoice />
      {loc.pincode ? (
        <Button title={t.mobile.common.done} variant="secondary" onPress={() => router.back()} />
      ) : null}
    </Screen>
  );
}
