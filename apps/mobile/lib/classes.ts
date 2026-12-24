import { useEffect, useState } from 'react';
import { api, call } from './api';
import { setClassLevels } from './logic';

let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Load the admin's class names once (D-186); built-in names until then or offline. */
export function loadClassLevels(): Promise<void> {
  loading ??= call(api.GET('/catalog/classes'))
    .then((r) => {
      setClassLevels(r.levels);
      loaded = true;
      for (const l of listeners) l();
    })
    .catch(() => {
      loading = null;
    });
  return loading;
}

/** Re-render when the class names arrive; returns whether they have. */
export function useClassLevels(): boolean {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    void loadClassLevels();
    return () => {
      listeners.delete(l);
    };
  }, []);
  return loaded;
}
