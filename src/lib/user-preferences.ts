/* Preferencias personales de cada trabajador. No confundir con
   restaurant_settings: acá cada usuario guarda lo suyo (sonido, tema,
   idioma) y lo mantiene al entrar desde otra tablet o computadora. */

export const PREFERENCES_STORAGE_KEY = 'lumen-preferences';

export const THEME_PREFERENCES = ['light', 'dark', 'system'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/* Tonos sintetizados con Web Audio (no requieren archivos de audio). */
export const SOUND_TONES = [
  { id: 'classic', label: 'Clásico', description: 'Doble pitido corto' },
  { id: 'bell', label: 'Campana', description: 'Ding-dong resonante' },
  { id: 'chime', label: 'Trino', description: 'Tres notas ascendentes' },
  { id: 'ding', label: 'Campanilla', description: 'Ding brillante de mostrador' },
  { id: 'ring', label: 'Teléfono', description: 'Ring-ring clásico' },
] as const;
export type SoundTone = (typeof SOUND_TONES)[number]['id'];

/* Idiomas disponibles en la interfaz. Hoy sólo español: el selector queda
   listo para sumar más idiomas sin cambiar el contrato de la API. */
export const APP_LANGUAGES = [{ id: 'es', label: 'Español' }] as const;
export type LanguagePreference = (typeof APP_LANGUAGES)[number]['id'];

export interface UserPreferences {
  soundEnabled: boolean;
  soundTone: SoundTone;
  theme: ThemePreference;
  language: LanguagePreference;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  soundEnabled: false,
  soundTone: 'classic',
  theme: 'system',
  language: 'es',
};

export function isThemePreference(value: unknown): value is ThemePreference {
  return (
    typeof value === 'string' &&
    (THEME_PREFERENCES as readonly string[]).includes(value)
  );
}

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return (
    typeof value === 'string' &&
    APP_LANGUAGES.some((language) => language.id === value)
  );
}

export function isSoundTone(value: unknown): value is SoundTone {
  return (
    typeof value === 'string' &&
    (SOUND_TONES as readonly { id: string }[]).some((tone) => tone.id === value)
  );
}

/* Normaliza filas de la base (snake_case) o respuestas parciales. Los
   valores inválidos caen al default: leer preferencias nunca debe romper. */
export function normalizeUserPreferences(raw: unknown): UserPreferences {
  const source =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const sound = source.soundEnabled ?? source.sound_enabled;
  const soundTone = source.soundTone ?? source.sound_tone;
  return {
    soundEnabled:
      typeof sound === 'boolean'
        ? sound
        : DEFAULT_USER_PREFERENCES.soundEnabled,
    soundTone: isSoundTone(soundTone)
      ? soundTone
      : DEFAULT_USER_PREFERENCES.soundTone,
    theme: isThemePreference(source.theme)
      ? source.theme
      : DEFAULT_USER_PREFERENCES.theme,
    language: isLanguagePreference(source.language)
      ? source.language
      : DEFAULT_USER_PREFERENCES.language,
  };
}

export type PreferencesPatchResult =
  | { ok: true; patch: Partial<UserPreferences> }
  | { ok: false; error: string };

/* Valida un PATCH parcial: sólo se aceptan los campos presentes. */
export function parseUserPreferencesPatch(raw: unknown): PreferencesPatchResult {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Datos inválidos' };
  }
  const source = raw as Record<string, unknown>;
  const patch: Partial<UserPreferences> = {};

  if (source.soundEnabled !== undefined) {
    if (typeof source.soundEnabled !== 'boolean') {
      return { ok: false, error: 'Preferencia de sonido inválida' };
    }
    patch.soundEnabled = source.soundEnabled;
  }

  if (source.soundTone !== undefined) {
    if (!isSoundTone(source.soundTone)) {
      return { ok: false, error: 'Tono de sonido inválido' };
    }
    patch.soundTone = source.soundTone;
  }

  if (source.theme !== undefined) {
    if (!isThemePreference(source.theme)) {
      return { ok: false, error: 'Tema inválido' };
    }
    patch.theme = source.theme;
  }

  if (source.language !== undefined) {
    if (!isLanguagePreference(source.language)) {
      return { ok: false, error: 'Idioma no disponible' };
    }
    patch.language = source.language;
  }

  if (Object.keys(patch).length === 0) {
    return { ok: false, error: 'Nada para actualizar' };
  }
  return { ok: true, patch };
}

export function mergeUserPreferences(
  base: UserPreferences,
  patch: Partial<UserPreferences>,
): UserPreferences {
  return { ...base, ...patch };
}
