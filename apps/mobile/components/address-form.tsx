import { useState } from 'react';
import { Linking, Switch, Text, View } from 'react-native';
import { currentFix } from '../lib/gps';
import { api, call, errorText, type Schemas } from '../lib/api';
import { t } from '../lib/i18n';
import { tenDigitPhone } from '../lib/logic';
import { Button, ErrorBox, Field } from './ui';

export function AddressForm({
  onSaved,
  defaultPincode,
  address,
}: {
  onSaved: (a: Schemas['Address']) => void;
  defaultPincode?: string | null;
  /** Change this saved address instead of adding a new one. */
  address?: Schemas['Address'];
}) {
  const [f, setF] = useState({
    name: address?.name ?? '',
    phone: address?.phone.replace(/^\+91/, '') ?? '',
    line1: address?.line1 ?? '',
    line2: address?.line2 ?? '',
    landmark: address?.landmark ?? '',
    city: address?.city ?? '',
    state: address?.state ?? '',
    pincode: address?.pincode ?? defaultPincode ?? '',
  });
  const [isDefault, setIsDefault] = useState(address ? address.isDefault : true);
  // Map pin from the phone's location (D-203), so the delivery person can navigate to it.
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(
    address && address.lat != null && address.lng != null
      ? { lat: address.lat, lng: address.lng }
      : null,
  );
  const [locating, setLocating] = useState(false);
  const [pinError, setPinError] = useState(false);
  const locate = async () => {
    setLocating(true);
    setPinError(false);
    const fix = await currentFix();
    setLocating(false);
    if (fix) setPin({ lat: Number(fix.lat.toFixed(6)), lng: Number(fix.lng.toFixed(6)) });
    else setPinError(true);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const phone = tenDigitPhone(f.phone);
      if (!phone) throw new Error(t.auth.invalidPhone);
      const body = {
        label: address?.label ?? null,
        name: f.name,
        phone,
        line1: f.line1,
        line2: f.line2 || null,
        landmark: f.landmark || null,
        city: f.city,
        state: f.state,
        pincode: f.pincode,
        isDefault: isDefault || undefined,
        lat: pin?.lat ?? null,
        lng: pin?.lng ?? null,
      };
      const a = address
        ? await call(api.PUT('/addresses/{id}', { params: { path: { id: address.id } }, body }))
        : await call(api.POST('/addresses', { body }));
      onSaved(a);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="gap-3">
      {error ? <ErrorBox message={error} /> : null}
      <Field
        label={t.checkout.name}
        value={f.name}
        onChangeText={set('name')}
        autoComplete="name"
      />
      <Field
        label={t.checkout.phone}
        value={f.phone}
        onChangeText={set('phone')}
        keyboardType="phone-pad"
      />
      <Field label={t.checkout.line1} value={f.line1} onChangeText={set('line1')} />
      <Field label={t.checkout.line2} value={f.line2} onChangeText={set('line2')} />
      <Field label={t.checkout.landmark} value={f.landmark} onChangeText={set('landmark')} />
      <Field label={t.checkout.city} value={f.city} onChangeText={set('city')} />
      <Field label={t.checkout.state} value={f.state} onChangeText={set('state')} />
      <Field
        label={t.checkout.pincode}
        value={f.pincode}
        onChangeText={(v) => set('pincode')(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
      />
      <View className="gap-2 rounded-xl bg-ink-50 p-3" testID="address-pin">
        <Text className="text-sm font-semibold text-ink-900">{t.addresses.pin.title}</Text>
        {pin ? (
          <>
            <Text className="text-sm text-success">{t.addresses.pin.set}</Text>
            <View className="flex-row flex-wrap gap-2">
              <Button
                title={t.addresses.pin.view}
                variant="secondary"
                onPress={() =>
                  Linking.openURL(
                    `https://www.google.com/maps/search/?api=1&query=${pin.lat},${pin.lng}`,
                  )
                }
              />
              <Button
                title={t.addresses.pin.again}
                variant="secondary"
                busy={locating}
                onPress={locate}
              />
              <Button title={t.addresses.pin.remove} variant="ghost" onPress={() => setPin(null)} />
            </View>
          </>
        ) : (
          <>
            <Text className="text-sm text-ink-500">{t.addresses.pin.hint}</Text>
            <Button
              title={t.addresses.pin.use}
              variant="secondary"
              busy={locating}
              onPress={locate}
            />
            {pinError ? (
              <Text className="text-sm text-danger">{t.addresses.pin.deniedApp}</Text>
            ) : null}
          </>
        )}
      </View>
      <View className="flex-row items-center justify-between">
        <Text className="text-sm text-ink-700">{t.addresses.useAsDefault}</Text>
        <Switch value={isDefault} onValueChange={setIsDefault} />
      </View>
      <Button title={t.checkout.saveAddress} busy={busy} onPress={() => save()} />
    </View>
  );
}

export const addressText = (a: {
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
}) => [a.line1, a.line2, a.landmark, a.city, `${a.state} ${a.pincode}`].filter(Boolean).join(', ');
