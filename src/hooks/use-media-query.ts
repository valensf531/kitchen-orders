'use client';

import { useCallback, useSyncExternalStore } from 'react';

/* Media query reactiva sin mismatch de hidratación: en el servidor se asume
   el layout mobile-first y el cliente corrige al montar. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', listener);
      return () => mql.removeEventListener('change', listener);
    },
    [query],
  );
  const getSnapshot = useCallback(
    () => window.matchMedia(query).matches,
    [query],
  );
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
