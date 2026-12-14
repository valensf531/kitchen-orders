'use client';

import { useCallback, useSyncExternalStore } from 'react';

/*
 * Reloj compartido por intervalos. Antes cada tarjeta abría su propio
 * setInterval de 1s (decenas de timers en pantalla); ahora hay un único
 * timer por intervalo usado (1s, 5s, 15s, 60s) y los componentes se
 * suscriben como observadores.
 */
type Bucket = {
  now: number;
  listeners: Set<() => void>;
  timer: ReturnType<typeof setInterval> | null;
};

const buckets = new Map<number, Bucket>();

function getBucket(intervalMs: number): Bucket {
  let bucket = buckets.get(intervalMs);
  if (!bucket) {
    bucket = { now: Date.now(), listeners: new Set(), timer: null };
    buckets.set(intervalMs, bucket);
  }
  return bucket;
}

function subscribe(intervalMs: number, listener: () => void): () => void {
  const bucket = getBucket(intervalMs);
  bucket.listeners.add(listener);
  if (!bucket.timer) {
    bucket.now = Date.now();
    bucket.timer = setInterval(() => {
      bucket.now = Date.now();
      bucket.listeners.forEach((callback) => callback());
    }, intervalMs);
  }
  return () => {
    bucket.listeners.delete(listener);
    if (bucket.listeners.size === 0 && bucket.timer) {
      clearInterval(bucket.timer);
      bucket.timer = null;
    }
  };
}

export function useNow(intervalMs = 1000) {
  const subscribeFn = useCallback(
    (listener: () => void) => subscribe(intervalMs, listener),
    [intervalMs],
  );
  const getSnapshot = useCallback(() => getBucket(intervalMs).now, [intervalMs]);
  return useSyncExternalStore(subscribeFn, getSnapshot, getSnapshot);
}
