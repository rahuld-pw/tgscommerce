import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, call, setUnauthorizedHandler } from './api';
import { availableModes, initialMode, type AppMode, type Grant } from './logic';
import { kv, loadMem, mem, setToken } from './store';
import { unregisterPush } from './push';

export interface AppUser {
  userId: string;
  phone: string | null;
  email: string | null;
  fullName: string | null;
  roles: Grant[];
}

interface Session {
  ready: boolean;
  user: AppUser | null;
  mode: AppMode;
  modes: AppMode[];
  setMode: (m: AppMode) => void;
  /** After /auth/otp/verify or /auth/password. */
  signIn: (token: string, user: AppUser) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<AppUser | null>(null);
  const [mode, setModeState] = useState<AppMode>('customer');

  const clear = useCallback(async () => {
    await setToken(null);
    setUser(null);
    setModeState('customer');
  }, []);

  const refresh = useCallback(async () => {
    if (!mem.token) return setUser(null);
    try {
      const r = await call(api.GET('/me'));
      const u = r.user as unknown as AppUser;
      setUser(u);
      setModeState(initialMode(await kv.get('mode'), u.roles));
    } catch (e) {
      if ((e as { status?: number }).status === 401) await clear();
    }
  }, [clear]);

  useEffect(() => {
    setUnauthorizedHandler(() => void clear());
    void (async () => {
      await loadMem();
      await refresh();
      setReady(true);
    })();
    return () => setUnauthorizedHandler(null);
  }, [clear, refresh]);

  const value = useMemo<Session>(
    () => ({
      ready,
      user,
      mode,
      modes: availableModes(user?.roles ?? []),
      setMode: (m) => {
        setModeState(m);
        void kv.set('mode', m);
      },
      signIn: async (token, u) => {
        await setToken(token);
        setUser(u);
        setModeState(initialMode(await kv.get('mode'), u.roles));
      },
      signOut: async () => {
        await unregisterPush().catch(() => undefined);
        await call(api.POST('/auth/logout')).catch(() => undefined);
        await clear();
      },
      refresh,
    }),
    [ready, user, mode, clear, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
