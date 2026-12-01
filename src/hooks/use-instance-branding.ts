'use client';

import { useEffect, useState } from 'react';

export interface InstanceBranding {
  name: string;
  logoUrl: string | null;
  themePrimary: string;
}

const FALLBACK: InstanceBranding = {
  name: '',
  logoUrl: null,
  themePrimary: '#0f766e',
};

const UPDATE_EVENT = 'instance-branding-updated';

let cached: InstanceBranding | null = null;
let inflight: Promise<InstanceBranding> | null = null;

function normalize(value: unknown): InstanceBranding {
  const record =
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    name: typeof record.name === 'string' ? record.name.trim() : '',
    logoUrl: typeof record.logoUrl === 'string' && record.logoUrl ? record.logoUrl : null,
    themePrimary:
      typeof record.themePrimary === 'string' && /^#[0-9a-fA-F]{6}$/.test(record.themePrimary)
        ? record.themePrimary
        : FALLBACK.themePrimary,
  };
}

function load(): Promise<InstanceBranding> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = fetch('/api/public/branding')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => normalize(data))
      .catch(() => FALLBACK)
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

/* La marca se cachea en memoria para que login, sidebar y avisos compartan
   una sola consulta. Al guardar Marca se actualiza sin recargar. */
export function updateInstanceBranding(branding: InstanceBranding) {
  cached = normalize(branding);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<InstanceBranding>(UPDATE_EVENT, { detail: cached }),
    );
  }
}

export function useInstanceBranding(): InstanceBranding {
  const [branding, setBranding] = useState<InstanceBranding>(cached ?? FALLBACK);

  useEffect(() => {
    let active = true;
    void load().then((value) => {
      if (active) setBranding(value);
    });
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent<InstanceBranding>).detail;
      if (detail) setBranding(normalize(detail));
    };
    window.addEventListener(UPDATE_EVENT, onUpdate);
    return () => {
      active = false;
      window.removeEventListener(UPDATE_EVENT, onUpdate);
    };
  }, []);

  return branding;
}
