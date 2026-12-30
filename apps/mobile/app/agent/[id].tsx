import { formatInr } from '@gk/api-client';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { addressText } from '../../components/address-form';
import { CodeKeypad } from '../../components/keypad';
import { Scanner } from '../../components/scanner';
import { appendPhotos, PhotoPicker, type Photo } from '../../components/photos';
import {
  Badge,
  Body,
  Button,
  Card,
  Chips,
  ErrorBox,
  Field,
  H1,
  H2,
  Loading,
  Muted,
  Notice,
  Screen,
} from '../../components/ui';
import { api, call, errorText, postForm, type Schemas } from '../../lib/api';
import { currentFix } from '../../lib/gps';
import { LiveShare } from '../../components/live-share';
import { format, t } from '../../lib/i18n';
import { istDateTime, parseDeliveryScan } from '../../lib/logic';
import { useLoad } from '../../lib/use-load';

type Detail = Schemas['ShipmentDetail'];
type FailReason = keyof typeof t.agent.failReasons;
type Fix = { lat: number; lng: number } | null;

function mapsUrl(s: Detail, mapUrl: string | null | undefined) {
  if (mapUrl) return mapUrl;
  // The customer's map pin, when they saved one (D-203).
  const a = s.address;
  if (a && typeof a.lat === 'number' && typeof a.lng === 'number')
    return `https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}`;
  const q = s.address ? addressText(s.address) : '';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

function OpenBox({ s, onSaved }: { s: Detail; onSaved: (d: Detail) => void }) {
  const [state, setState] = useState<
    Record<string, { ok: boolean; reason: string; photos: Photo[] }>
  >(
    Object.fromEntries(
      s.items.map((i) => [
        i.id,
        { ok: i.openBoxResult !== 'rejected', reason: i.rejectReason ?? '', photos: [] },
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append(
        'results',
        JSON.stringify(
          s.items.map((i) => ({
            shipmentItemId: i.id,
            ok: state[i.id]!.ok,
            reason: state[i.id]!.ok ? null : state[i.id]!.reason || null,
          })),
        ),
      );
      for (const i of s.items)
        if (!state[i.id]!.ok) appendPhotos(form, `photo.${i.id}`, state[i.id]!.photos.slice(0, 1));
      onSaved((await postForm<{ shipment: Detail }>(`/shipments/${s.id}/open-box`, form)).shipment);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card testID="open-box">
      <H2>{t.agent.openBox}</H2>
      <Muted>{t.agent.openBoxHint}</Muted>
      {s.items.map((i) => {
        const v = state[i.id]!;
        const set = (patch: Partial<typeof v>) =>
          setState({ ...state, [i.id]: { ...v, ...patch } });
        return (
          <View key={i.id} className="gap-2 border-t border-ink-100 pt-2">
            <Body>
              {i.name} × {i.quantity}
            </Body>
            <Chips
              options={[
                { value: 'ok', label: t.agent.itemOk },
                { value: 'rejected', label: t.agent.itemRejected },
              ]}
              value={v.ok ? 'ok' : 'rejected'}
              onChange={(x) => set({ ok: x === 'ok' })}
            />
            {!v.ok ? (
              <>
                <Field
                  label={t.agent.rejectReason}
                  value={v.reason}
                  onChangeText={(x) => set({ reason: x })}
                />
                <PhotoPicker
                  label={t.agent.rejectPhoto}
                  photos={v.photos}
                  max={1}
                  onChange={(p) => set({ photos: p })}
                />
              </>
            ) : null}
          </View>
        );
      })}
      {error ? <ErrorBox message={error} /> : null}
      <Button
        title={t.agent.saveChecklist}
        busy={busy}
        disabled={s.items.some((i) => !state[i.id]!.ok && !state[i.id]!.photos.length)}
        onPress={() => save()}
      />
    </Card>
  );
}

function GpsToggle({ fix, setFix }: { fix: Fix; setFix: (f: Fix) => void }) {
  const [busy, setBusy] = useState(false);
  return fix ? (
    <Muted>
      {format(t.mobile.agent.locationAttached, {
        lat: fix.lat.toFixed(5),
        lng: fix.lng.toFixed(5),
      })}
    </Muted>
  ) : (
    <Button
      title={t.mobile.agent.attachLocation}
      variant="secondary"
      busy={busy}
      onPress={() => {
        setBusy(true);
        void currentFix()
          .then((f) => setFix(f))
          .finally(() => setBusy(false));
      }}
    />
  );
}

function addFix(form: FormData, fix: Fix) {
  if (!fix) return;
  form.append('lat', String(fix.lat));
  form.append('lng', String(fix.lng));
}

export default function Drop() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const r = useLoad(
    async () =>
      (await call(api.GET('/shipments/{shipmentId}', { params: { path: { shipmentId: id } } })))
        .shipment,
    [id],
  );
  // Cash to collect and the map link come with the drop list.
  const drop = useLoad(
    async () => (await call(api.GET('/agent/drops'))).drops.find((d) => d.id === id) ?? null,
    [id],
  );
  const [otp, setOtp] = useState('');
  const [scan, setScan] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [fix, setFix] = useState<Fix>(null);
  const [failing, setFailing] = useState(false);
  const [failReason, setFailReason] = useState<FailReason>('not_home');
  const [failDetail, setFailDetail] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  if (r.loading && !r.data) return <Loading />;
  const s = r.data;
  if (!s)
    return (
      <Screen>
        <ErrorBox message={r.error ?? t.common.error} onRetry={r.reload} />
      </Screen>
    );
  const out = s.status === 'out_for_delivery';
  const pendingBox = s.openBox && s.items.some((i) => i.openBoxResult === 'pending');
  const collect = drop.data?.collectPaise ?? 0;

  const deliver = () =>
    run('deliver', async () => {
      const form = new FormData();
      form.append('otp', otp);
      addFix(form, fix);
      appendPhotos(form, 'photos', photos);
      const res = await postForm<Schemas['DeliveryOutcome']>(`/shipments/${s.id}/deliver`, form);
      if (!res.ok) {
        setError(
          [
            res.message,
            res.attemptsLeft != null
              ? format(t.fulfilment.triesLeft, { n: res.attemptsLeft })
              : null,
          ]
            .filter(Boolean)
            .join(' · '),
        );
        return;
      }
      setDone(
        res.status === 'delivered' ? t.mobile.agent.completed : t.mobile.agent.returnedAtDoor,
      );
      setOtp('');
      setPhotos([]);
      void r.reload();
    });

  const fail = () =>
    run('fail', async () => {
      const form = new FormData();
      form.append('reason', t.agent.failReasons[failReason]);
      if (failDetail.trim()) form.append('detail', failDetail.trim());
      addFix(form, fix);
      appendPhotos(form, 'photos', photos);
      r.setData((await postForm<{ shipment: Detail }>(`/shipments/${s.id}/fail`, form)).shipment);
      setFailing(false);
      setPhotos([]);
    });

  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: format(t.agent.drop, { no: s.shipmentNo }) }} />
      {done ? <Notice tone="success" message={done} /> : null}
      <Card>
        <View className="flex-row items-center justify-between">
          <H1>{s.customerName}</H1>
          <Badge label={t.orders.shipmentStatus[s.status]} tone="info" />
        </View>
        {s.address ? <Body>{addressText(s.address)}</Body> : null}
        {collect ? (
          <Text className="text-base font-bold text-warning">
            {format(t.agent.collect, { amount: formatInr(collect) })}
          </Text>
        ) : null}
        <View className="flex-row gap-2">
          {s.customerPhone ? (
            <View className="flex-1">
              <Button
                title={t.agent.call}
                variant="secondary"
                onPress={() => Linking.openURL(`tel:${s.customerPhone}`)}
              />
            </View>
          ) : null}
          <View className="flex-1">
            <Button
              title={drop.data?.pinned ? t.agent.navigatePin : t.agent.navigate}
              variant="secondary"
              onPress={() => Linking.openURL(mapsUrl(s, drop.data?.mapUrl))}
            />
          </View>
        </View>
        {s.items.map((i) => (
          <Muted key={i.id}>
            {i.name} × {i.quantity}
          </Muted>
        ))}
      </Card>
      {out && s.mode === 'own_delivery' && s.as.includes('agent') ? (
        <LiveShare shipmentId={s.id} />
      ) : null}
      {error ? <ErrorBox message={error} /> : null}

      {s.next.includes('out_for_delivery') && s.as.includes('agent') ? (
        <Button
          title={t.agent.start}
          busy={busy === 'start'}
          onPress={() =>
            void run('start', async () => {
              const res = await call(
                api.POST('/shipments/{shipmentId}/actions', {
                  params: { path: { shipmentId: s.id } },
                  body: { action: 'dispatch', version: s.version },
                }),
              );
              r.setData(res.shipment);
            })
          }
        />
      ) : null}

      {out && s.openBox ? <OpenBox s={s} onSaved={r.setData} /> : null}

      {out && !pendingBox && !failing ? (
        <Card testID="deliver">
          <H2>{t.agent.otp}</H2>
          <Muted>{t.agent.otpHint}</Muted>
          <Button title={t.agent.scan.scan} variant="secondary" onPress={() => setScan(true)} />
          <CodeKeypad label={t.agent.otp} value={otp} onChange={setOtp} />
          <Scanner
            visible={scan}
            onClose={() => setScan(false)}
            onScan={(data) => {
              setScan(false);
              const code = parseDeliveryScan(data, s.shipmentNo);
              if (code === 'other') return setError(t.mobile.scanner.otherDelivery);
              if (!code) return setError(t.mobile.scanner.notDelivery);
              setError(null);
              setOtp(code);
            }}
          />
          <PhotoPicker label={t.agent.photo} photos={photos} onChange={setPhotos} />
          <GpsToggle fix={fix} setFix={setFix} />
          <Button
            title={t.agent.complete}
            busy={busy === 'deliver'}
            disabled={otp.length !== 6}
            onPress={() => deliver()}
          />
          {s.otpSendsLeft != null ? (
            <Button
              title={`${t.agent.resend} (${format(t.agent.sendsLeft, { n: s.otpSendsLeft })})`}
              variant="ghost"
              disabled={s.otpSendsLeft <= 0}
              busy={busy === 'resend'}
              onPress={() =>
                void run('resend', async () => {
                  const res = await call(
                    api.POST('/shipments/{shipmentId}/resend-otp', {
                      params: { path: { shipmentId: s.id } },
                    }),
                  );
                  r.setData(res.shipment);
                })
              }
            />
          ) : null}
        </Card>
      ) : null}

      {out && !failing ? (
        <Button title={t.agent.fail} variant="secondary" onPress={() => setFailing(true)} />
      ) : null}
      {out && failing ? (
        <Card>
          <H2>{t.agent.failReason}</H2>
          <Chips
            options={(Object.keys(t.agent.failReasons) as FailReason[]).map((k) => ({
              value: k,
              label: t.agent.failReasons[k],
            }))}
            value={failReason}
            onChange={setFailReason}
          />
          <Field
            label={t.mobile.agent.failDetail}
            value={failDetail}
            onChangeText={setFailDetail}
          />
          <PhotoPicker label={t.fulfilment.photos} photos={photos} onChange={setPhotos} />
          <GpsToggle fix={fix} setFix={setFix} />
          <Button
            title={t.agent.fail}
            variant="danger"
            busy={busy === 'fail'}
            onPress={() => fail()}
          />
          <Button
            title={t.mobile.common.cancel}
            variant="ghost"
            onPress={() => setFailing(false)}
          />
        </Card>
      ) : null}

      <Card>
        <H2>{t.fulfilment.timeline}</H2>
        {s.events.map((e) => (
          <Muted key={e.at + e.to}>
            {istDateTime(e.at)} · {t.orders.shipmentStatus[e.to]}
            {e.reason ? ` · ${e.reason}` : ''}
          </Muted>
        ))}
      </Card>
    </Screen>
  );
}
