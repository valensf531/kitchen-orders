'use client';

import { useEffect, useRef } from 'react';
import {
  DEFAULT_USER_PREFERENCES,
  type SoundTone,
} from '@/lib/user-preferences';

/* Un único AudioContext reutilizado: crear uno por beep agotaba recursos en
   tablets que quedan días abiertas. */
let sharedContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioContextCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof window.AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) return null;
  if (!sharedContext) sharedContext = new AudioContextCtor();
  return sharedContext;
}

type ToneNote = {
  frequency: number;
  start: number;
  duration: number;
  type: OscillatorType;
  peak: number;
};

/* Cinco timbres distintos, todos sintetizados con Web Audio (sin archivos). */
const SOUND_PATTERNS: Record<SoundTone, ToneNote[]> = {
  classic: [
    { frequency: 880, start: 0, duration: 0.16, type: 'sine', peak: 0.4 },
    { frequency: 880, start: 0.18, duration: 0.16, type: 'sine', peak: 0.4 },
  ],
  bell: [
    { frequency: 1318.5, start: 0, duration: 0.5, type: 'triangle', peak: 0.32 },
    { frequency: 987.8, start: 0.18, duration: 0.65, type: 'triangle', peak: 0.28 },
  ],
  chime: [
    { frequency: 659.25, start: 0, duration: 0.22, type: 'sine', peak: 0.32 },
    { frequency: 783.99, start: 0.12, duration: 0.24, type: 'sine', peak: 0.32 },
    { frequency: 1046.5, start: 0.24, duration: 0.34, type: 'sine', peak: 0.32 },
  ],
  /* Campanilla: fundamental agudo con parciales que decaen más rápido y un
     segundo golpe corto, como el timbre de un mostrador. */
  ding: [
    { frequency: 1567.98, start: 0, duration: 0.7, type: 'sine', peak: 0.3 },
    { frequency: 3135.96, start: 0, duration: 0.45, type: 'sine', peak: 0.16 },
    { frequency: 4329, start: 0, duration: 0.3, type: 'sine', peak: 0.1 },
    { frequency: 1567.98, start: 0.24, duration: 0.55, type: 'sine', peak: 0.18 },
    { frequency: 3135.96, start: 0.24, duration: 0.32, type: 'sine', peak: 0.09 },
  ],
  /* Teléfono: dos ráfagas de 440/480 Hz, el ring-ring clásico. */
  ring: [
    { frequency: 440, start: 0, duration: 0.35, type: 'sine', peak: 0.28 },
    { frequency: 480, start: 0, duration: 0.35, type: 'sine', peak: 0.2 },
    { frequency: 440, start: 0.45, duration: 0.35, type: 'sine', peak: 0.28 },
    { frequency: 480, start: 0.45, duration: 0.35, type: 'sine', peak: 0.2 },
  ],
};

export function playSound(
  tone: SoundTone = DEFAULT_USER_PREFERENCES.soundTone,
) {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime;
    for (const note of SOUND_PATTERNS[tone] ?? SOUND_PATTERNS.classic) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + note.start;
      const end = start + note.duration;
      osc.type = note.type;
      osc.frequency.value = note.frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(note.peak, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    }
  } catch {
    /* autoplay bloqueado por el navegador: se habilita al interactuar. */
  }
}

/*
 * Suena cuando llega un pedido nuevo. Recibe la lista de ids como clave
 * (string estable) para no depender de identidades de arrays.
 */
export function useNewOrderSound(
  ordersKey: string,
  enabled: boolean,
  tone: SoundTone = DEFAULT_USER_PREFERENCES.soundTone,
) {
  const previousKey = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      previousKey.current = ordersKey;
      return;
    }
    if (previousKey.current === null) {
      /* La primera carga no suena: evita un beep al abrir la pantalla. */
      previousKey.current = ordersKey;
      return;
    }
    if (ordersKey !== previousKey.current) {
      const previous = new Set(previousKey.current.split(',').filter(Boolean));
      const hasNew = ordersKey.split(',').some((id) => id && !previous.has(id));
      if (hasNew) playSound(tone);
      previousKey.current = ordersKey;
    }
  }, [ordersKey, enabled, tone]);
}
