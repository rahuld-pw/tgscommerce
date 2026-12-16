import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { CodeKeypad } from '../../../components/keypad';
import { Scanner } from '../../../components/scanner';
import {
  Body,
  Button,
  Card,
  ErrorBox,
  Field,
  H2,
  Muted,
  Notice,
  Screen,
} from '../../../components/ui';
import { api, call, errorText, type Schemas } from '../../../lib/api';
import { format, t } from '../../../lib/i18n';
import { istDateTime, parsePickupScan } from '../../../lib/logic';

/** Pickup desk: type the code (or scan the QR), check the match, hand over. */
export default function Pickup() {
  const { loc } = useLocalSearchParams<{ loc: string }>();
  const [code, setCode] = useState('');
  const [ref, setRef] = useState('');
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Schemas['CodeCheck'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const reset = () => {
    setCode('');
    setRef('');
    setResult(null);
    setError(null);
  };

  const verify = async (c = code, r = ref) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await call(
        api.POST('/staff/locations/{locationId}/pickup/verify', {
          params: { path: { locationId: loc } },
          body: { code: c, ref: r.trim() || null },
        }),
      );
      setResult(res);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handover = async (m: Schemas['PickupMatch']) => {
    setBusy(true);
    setError(null);
    try {
      const res = await call(
        api.POST('/shipments/{shipmentId}/handover', {
          params: { path: { shipmentId: m.shipmentId } },
          body: { code },
        }),
      );
      if (res.ok) {
        reset();
        setDone(res.message ?? t.fulfilment.handover);
      } else setResult(res);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const match = result?.ok ? result.match : null;
  return (
    <Screen>
      {done ? <Notice tone="success" message={done} /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {match ? (
        <Card testID="pickup-match">
          <H2>{match.shipmentNo}</H2>
          <Muted>
            {format(t.fulfilment.order, { no: match.orderNo })}
            {match.customerName ? ` · ${match.customerName}` : ''}
          </Muted>
          <Notice tone="success" message={t.fulfilment.handoverHint} />
          {match.items.map((i) => (
            <Body key={i.name}>
              {i.name} × {i.quantity}
            </Body>
          ))}
          <Button title={t.fulfilment.handover} busy={busy} onPress={() => void handover(match)} />
          <Button title={t.mobile.store.verifyNext} variant="ghost" onPress={reset} />
        </Card>
      ) : (
        <>
          <Muted>{t.fulfilment.verifyHint}</Muted>
          <Button title={t.mobile.scanner.scan} variant="secondary" onPress={() => setScan(true)} />
          <CodeKeypad label={t.fulfilment.code} value={code} onChange={setCode} />
          <Field
            label={t.fulfilment.ref}
            value={ref}
            onChangeText={setRef}
            autoCapitalize="characters"
          />
          {result && !result.ok ? (
            <ErrorBox
              message={[
                result.message,
                result.lockedUntil
                  ? format(t.fulfilment.lockedUntil, { time: istDateTime(result.lockedUntil) })
                  : result.attemptsLeft != null
                    ? format(t.fulfilment.triesLeft, { n: result.attemptsLeft })
                    : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            />
          ) : null}
          <Button
            title={t.fulfilment.verify}
            busy={busy}
            disabled={code.length !== 6}
            onPress={() => void verify()}
          />
        </>
      )}
      <Scanner
        visible={scan}
        onClose={() => setScan(false)}
        onScan={(data) => {
          setScan(false);
          const p = parsePickupScan(data);
          if (!p) return setError(t.mobile.scanner.notPickup);
          setCode(p.code);
          setRef(p.ref ?? '');
          void verify(p.code, p.ref ?? '');
        }}
      />
    </Screen>
  );
}
