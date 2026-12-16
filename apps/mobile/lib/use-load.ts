import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText } from './api';

/** Load data on mount / when deps change, with pull-to-refresh and a reload function. */
export function useLoad<T>(fn: () => Promise<T>, deps: readonly unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const seq = useRef(0);

  const run = useCallback(async (mode: 'load' | 'refresh' | 'quiet') => {
    const n = ++seq.current;
    if (mode === 'load') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const d = await fnRef.current();
      if (n === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (n === seq.current) setError(errorText(e));
    } finally {
      if (n === seq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  // The caller passes deps explicitly (like useEffect).
  useEffect(() => void run('load'), deps);

  return {
    data,
    setData,
    error,
    loading,
    refreshing,
    refresh: () => run('refresh'),
    reload: () => run('quiet'),
  };
}

/** Reload quietly when the screen comes back into focus (not on the first focus). */
export function useReloadOnFocus(reload: () => Promise<void>) {
  const ref = useRef(reload);
  ref.current = reload;
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) first.current = false;
      else void ref.current();
    }, []),
  );
}
