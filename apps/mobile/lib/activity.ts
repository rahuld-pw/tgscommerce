import { useSyncExternalStore } from 'react';

/** Count of API calls in flight, for the thin activity bar at the top of the app. */
let inflight = 0;
/** Shown once a call has run 200 ms, so quick calls do not flicker. */
let shown = false;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
function emit() {
  if (inflight > 0 && !shown && !timer)
    timer = setTimeout(() => {
      timer = null;
      if (inflight > 0) {
        shown = true;
        notify();
      }
    }, 200);
  if (inflight === 0) {
    if (timer) clearTimeout(timer);
    timer = null;
    if (shown) {
      shown = false;
      notify();
    }
  }
}

export async function track<T>(p: Promise<T>): Promise<T> {
  inflight += 1;
  emit();
  try {
    return await p;
  } finally {
    inflight -= 1;
    emit();
  }
}

export function useBusy(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => shown,
  );
}
