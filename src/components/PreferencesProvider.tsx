'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DEFAULT_USER_PREFERENCES,
  PREFERENCES_STORAGE_KEY,
  isThemePreference,
  mergeUserPreferences,
  normalizeUserPreferences,
  type ThemePreference,
  type UserPreferences,
} from '@/lib/user-preferences';

type UpdateResult = { ok: boolean; error?: string };

interface PreferencesContextValue {
  preferences: UserPreferences;
  loaded: boolean;
  saving: boolean;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<UpdateResult>;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function effectiveDark(theme: ThemePreference): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyTheme(theme: ThemePreference) {
  const root = document.documentElement;
  const dark = effectiveDark(theme);
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
}

/* El tema se lee de la caché en el primer render (sólo en el cliente) para
   no contradecir el script que ya pintó oscuro. Sonido e idioma se confirman
   con la API. */
function getInitialTheme(): ThemePreference {
  if (typeof window === 'undefined') return DEFAULT_USER_PREFERENCES.theme;
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_USER_PREFERENCES.theme;
    const parsed = JSON.parse(raw) as { theme?: unknown };
    return isThemePreference(parsed.theme)
      ? parsed.theme
      : DEFAULT_USER_PREFERENCES.theme;
  } catch {
    return DEFAULT_USER_PREFERENCES.theme;
  }
}

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [preferences, setPreferences] = useState<UserPreferences>(() => ({
    ...DEFAULT_USER_PREFERENCES,
    theme: getInitialTheme(),
  }));
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const preferencesRef = useRef(preferences);

  useEffect(() => {
    preferencesRef.current = preferences;
  }, [preferences]);

  useEffect(() => {
    let active = true;
    fetch('/api/preferences')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setPreferences(normalizeUserPreferences(data.preferences));
      })
      .catch(() => {
        /* Sin conexión seguimos con la caché o los defaults. */
      })
      .finally(() => {
        if (active) setLoaded(true);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    /* Al salir del panel (o cambiar de usuario) no dejamos el modo oscuro
       pegado en el <html> de las páginas públicas. */
    return () => {
      document.documentElement.classList.remove('dark');
      document.documentElement.style.colorScheme = '';
    };
  }, []);

  useEffect(() => {
    applyTheme(preferences.theme);
    document.documentElement.lang = preferences.language;

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (preferences.theme === 'system') applyTheme('system');
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [preferences.theme, preferences.language]);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(
        PREFERENCES_STORAGE_KEY,
        JSON.stringify(preferences),
      );
    } catch {
      /* almacenamiento lleno o bloqueado: no afecta la app */
    }
  }, [preferences, loaded]);

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>): Promise<UpdateResult> => {
      const previous = preferencesRef.current;
      setPreferences(mergeUserPreferences(previous, patch));
      setSaving(true);
      try {
        const res = await fetch('/api/preferences', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setPreferences(previous);
          return {
            ok: false,
            error: data?.error || 'No se pudieron guardar las preferencias.',
          };
        }
        setPreferences(normalizeUserPreferences(data?.preferences));
        return { ok: true };
      } catch {
        setPreferences(previous);
        return {
          ok: false,
          error: 'Error de red. Revisá tu conexión e intentá de nuevo.',
        };
      } finally {
        setSaving(false);
      }
    },
    [],
  );

  const value = useMemo(
    () => ({ preferences, loaded, saving, updatePreferences }),
    [preferences, loaded, saving, updatePreferences],
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesContextValue {
  const context = useContext(PreferencesContext);
  if (!context) {
    throw new Error('usePreferences debe usarse dentro de PreferencesProvider');
  }
  return context;
}
