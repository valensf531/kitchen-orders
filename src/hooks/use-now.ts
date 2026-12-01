'use client';

import { useEffect, useState } from 'react';

/* Reloj compartido por tarjetas y contadores. Cada componente decide el
   intervalo: 1s para el cronómetro de cocina, 5-15s para avisos. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(interval);
  }, [intervalMs]);

  return now;
}
