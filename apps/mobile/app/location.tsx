import { router } from 'expo-router';
import { useState } from 'react';
import { Button, ErrorBox, Field, Muted, Screen } from '../components/ui';
import { errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { LocationProblem, useLocation } from '../lib/location';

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
      router.back();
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
    </Screen>
  );
}
