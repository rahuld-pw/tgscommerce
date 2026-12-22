import * as Location from 'expo-location';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, call, type Schemas } from './api';
import { kv } from './store';

type Resolved = Schemas['ResolvedLocation'];
export type ShopMode = 'delivery' | 'pickup';
type PickupStore = Schemas['NearbyPickupStore'];

interface LocationState {
  pincode: string | null;
  city: string | null;
  /** Delivery or collect from a store in the shopper's city (D-118, D-120). */
  mode: ShopMode;
  setMode: (mode: ShopMode) => Promise<void>;
  /** Pickup stores for the pincode; null while loading or without a pincode. */
  stores: PickupStore[] | null;
  setPincode: (pincode: string) => Promise<Resolved>;
  /** Ask for permission, read GPS once and resolve the nearest pincode. */
  useCurrent: () => Promise<Resolved>;
}

const Ctx = createContext<LocationState | null>(null);

export class LocationProblem extends Error {
  constructor(readonly kind: 'denied' | 'unavailable') {
    super(kind);
  }
}

export function LocationProvider({ children }: { children: React.ReactNode }) {
  const [pincode, setPin] = useState<string | null>(null);
  const [city, setCity] = useState<string | null>(null);
  const [mode, setModeState] = useState<ShopMode>('delivery');
  // Null until the shopper picks: then pickup comes first where the city has a store (D-125).
  const [chosen, setChosen] = useState<ShopMode | null>(null);
  const [stores, setStores] = useState<PickupStore[] | null>(null);

  useEffect(() => {
    // The saved choice first, so the pincode effect below sees it.
    void Promise.all([kv.get('shop_mode'), kv.get('pincode')]).then(([m, p]) => {
      if (m === 'pickup' || m === 'delivery') {
        setChosen(m);
        setModeState(m);
      }
      if (!p) return;
      const [pin, c] = p.split('|');
      setPin(pin ?? null);
      setCity(c || null);
    });
  }, []);

  const setMode = useCallback(
    async (m: ShopMode) => {
      setModeState(m);
      setChosen(m);
      await kv.set('shop_mode', m);
      // The cart follows: items move to the chosen way where they can.
      if (pincode)
        await call(api.POST('/cart/fulfilment', { body: { to: m, pincode } })).catch(
          () => undefined,
        );
    },
    [pincode],
  );

  // Stores for the pincode; pickup falls back to delivery where there is none.
  useEffect(() => {
    setStores(null);
    if (!pincode) return;
    let live = true;
    call(api.GET('/location/pickup-stores', { params: { query: { pincode } } }))
      .then((r) => {
        if (!live) return;
        setStores(r.stores);
        if (r.stores.length === 0) setModeState((m) => (m === 'pickup' ? 'delivery' : m));
        else if (chosen !== 'delivery') {
          // Pickup first: store-stocked cart items go to the city store.
          setModeState('pickup');
          void call(api.POST('/cart/fulfilment', { body: { to: 'pickup', pincode } })).catch(
            () => undefined,
          );
        }
      })
      .catch(() => live && setStores([]));
    return () => {
      live = false;
    };
    // `chosen` is read once per pincode on purpose: a later choice goes through setMode.
  }, [pincode]);

  const save = useCallback(async (loc: Resolved) => {
    setPin(loc.pincode);
    setCity(loc.city);
    await kv.set('pincode', `${loc.pincode}|${loc.city}`);
    // The cart prices delivery for this pincode too.
    await call(api.PATCH('/cart', { body: { pincode: loc.pincode } })).catch(() => undefined);
    return loc;
  }, []);

  const value = useMemo<LocationState>(
    () => ({
      pincode,
      city,
      mode,
      setMode,
      stores,
      setPincode: async (p) =>
        save((await call(api.POST('/location/resolve', { body: { pincode: p } }))).location),
      useCurrent: async () => {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== 'granted') throw new LocationProblem('denied');
        let pos: Location.LocationObject;
        try {
          pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        } catch {
          throw new LocationProblem('unavailable');
        }
        const r = await call(
          api.POST('/location/resolve', {
            body: { lat: pos.coords.latitude, lng: pos.coords.longitude },
          }),
        );
        return save(r.location);
      },
    }),
    [pincode, city, mode, setMode, stores, save],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLocation(): LocationState {
  const s = useContext(Ctx);
  if (!s) throw new Error('useLocation outside LocationProvider');
  return s;
}
