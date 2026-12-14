'use client';

import { useEffect, useState } from 'react';

const UPDATE_EVENT = 'reservations-enabled-updated';

let cached: boolean | null = null;
let inflight: Promise<boolean> | null = null;

/* Si la API antigua no manda el campo, se asume activo (default del
   producto). Si la consulta falla, se oculta el módulo (secure default). */
function readEnabled(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const record = data as Record<string, unknown>;
  return typeof record.reservationsEnabled === 'boolean'
    ? record.reservationsEnabled
    : true;
}

function load(): Promise<boolean> {
  if (cached !== null) return Promise.resolve(cached);
  if (!inflight) {
    inflight = fetch('/api/settings')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => readEnabled(data))
      .catch(() => false)
      .then((value) => {
        cached = value;
        return value;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/* Actualiza el estado en memoria y avisa a Sidebar/KitchenDisplay sin
   recargar la página (se usa al guardar en Configuración). */
export function updateReservationsEnabled(value: boolean) {
  cached = value;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<boolean>(UPDATE_EVENT, { detail: value }));
  }
}

export function useReservationsEnabled(): { enabled: boolean; loaded: boolean } {
  const [state, setState] = useState(() => ({
    enabled: cached ?? false,
    loaded: cached !== null,
  }));

  useEffect(() => {
    let active = true;
    void load().then((value) => {
      if (active) setState({ enabled: value, loaded: true });
    });
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') {
        setState({ enabled: detail, loaded: true });
      }
    };
    window.addEventListener(UPDATE_EVENT, onUpdate);
    return () => {
      active = false;
      window.removeEventListener(UPDATE_EVENT, onUpdate);
    };
  }, []);

  return state;
}
