import { describe, expect, it } from 'vitest';
import {
  DEFAULT_USER_PREFERENCES,
  SOUND_TONES,
  mergeUserPreferences,
  normalizeUserPreferences,
  parseUserPreferencesPatch,
} from './user-preferences';

describe('SOUND_TONES', () => {
  it('ofrece cinco tonos distintos', () => {
    expect(SOUND_TONES).toHaveLength(5);
    expect(new Set(SOUND_TONES.map((tone) => tone.id)).size).toBe(5);
    expect(SOUND_TONES.map((tone) => tone.id)).toContain(
      DEFAULT_USER_PREFERENCES.soundTone,
    );
  });
});

describe('normalizeUserPreferences', () => {
  it('usa los defaults cuando no hay datos', () => {
    expect(normalizeUserPreferences(null)).toEqual(DEFAULT_USER_PREFERENCES);
    expect(normalizeUserPreferences(undefined)).toEqual(DEFAULT_USER_PREFERENCES);
    expect(normalizeUserPreferences({})).toEqual(DEFAULT_USER_PREFERENCES);
  });

  it('acepta filas de la base con snake_case', () => {
    expect(
      normalizeUserPreferences({
        sound_enabled: true,
        sound_tone: 'bell',
        theme: 'dark',
        language: 'es',
      }),
    ).toEqual({
      soundEnabled: true,
      soundTone: 'bell',
      theme: 'dark',
      language: 'es',
    });
  });

  it('descarta valores inválidos sin romper', () => {
    expect(
      normalizeUserPreferences({
        soundEnabled: 'si',
        soundTone: 'gong',
        theme: 'neon',
        language: 'fr',
      }),
    ).toEqual(DEFAULT_USER_PREFERENCES);
  });
});

describe('parseUserPreferencesPatch', () => {
  it('acepta un patch válido', () => {
    expect(parseUserPreferencesPatch({ soundEnabled: true })).toEqual({
      ok: true,
      patch: { soundEnabled: true },
    });
    expect(
      parseUserPreferencesPatch({
        theme: 'dark',
        language: 'es',
        soundTone: 'chime',
      }),
    ).toEqual({
      ok: true,
      patch: { theme: 'dark', language: 'es', soundTone: 'chime' },
    });
  });

  it('rechaza tipos y valores inválidos', () => {
    expect(parseUserPreferencesPatch(null).ok).toBe(false);
    expect(parseUserPreferencesPatch({ theme: 'neon' }).ok).toBe(false);
    expect(parseUserPreferencesPatch({ language: 'fr' }).ok).toBe(false);
    expect(parseUserPreferencesPatch({ soundTone: 'gong' }).ok).toBe(false);
    expect(parseUserPreferencesPatch({ soundEnabled: 1 }).ok).toBe(false);
  });

  it('rechaza un patch vacío', () => {
    expect(parseUserPreferencesPatch({})).toEqual({
      ok: false,
      error: 'Nada para actualizar',
    });
  });
});

describe('mergeUserPreferences', () => {
  it('sólo pisa los campos del patch', () => {
    expect(
      mergeUserPreferences(DEFAULT_USER_PREFERENCES, {
        theme: 'dark',
        soundEnabled: true,
      }),
    ).toEqual({ ...DEFAULT_USER_PREFERENCES, theme: 'dark', soundEnabled: true });
  });
});
