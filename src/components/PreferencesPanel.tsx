'use client';

import { useState } from 'react';
import {
  Check,
  Globe,
  Loader2,
  Monitor,
  Moon,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  APP_LANGUAGES,
  SOUND_TONES,
  type LanguagePreference,
  type ThemePreference,
  type UserPreferences,
} from '@/lib/user-preferences';
import { playSound } from '@/hooks/use-new-order-sound';
import { usePreferences } from './PreferencesProvider';

const THEME_OPTIONS: {
  id: ThemePreference;
  label: string;
  icon: typeof Sun;
}[] = [
  { id: 'light', label: 'Claro', icon: Sun },
  { id: 'dark', label: 'Oscuro', icon: Moon },
  { id: 'system', label: 'Sistema', icon: Monitor },
];

/* Controles de preferencias del trabajador (sonido, tema e idioma).
   Se usan en el diálogo rápido del sidebar y en Configuración → Preferencias. */
export function PreferencesPanel() {
  const { preferences, loaded, saving, updatePreferences } = usePreferences();
  const [error, setError] = useState('');

  const save = async (patch: Partial<UserPreferences>) => {
    setError('');
    const result = await updatePreferences(patch);
    if (!result.ok) {
      setError(result.error ?? 'No se pudieron guardar los cambios.');
    }
  };

  const controlsDisabled = !loaded || saving;

  return (
    <div className="space-y-5">
      <section>
        <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-soft">
          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
          Sonido
        </h3>
        <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-line bg-canvas p-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">Avisos sonoros</p>
            <p className="text-xs text-ink-muted">
              Pedido nuevo en cocina y pedido listo en salón.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.soundEnabled}
            aria-label={
              preferences.soundEnabled
                ? 'Desactivar avisos sonoros'
                : 'Activar avisos sonoros'
            }
            disabled={controlsDisabled}
            onClick={() =>
              void save({ soundEnabled: !preferences.soundEnabled })
            }
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-60 ${
              preferences.soundEnabled
                ? 'border-positive bg-positive'
                : 'border-line bg-line'
            }`}
          >
            <span
              className={`inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#fff] text-[#57534e] shadow transition-transform ${
                preferences.soundEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            >
              {preferences.soundEnabled ? (
                <Volume2 className="h-3 w-3" aria-hidden="true" />
              ) : (
                <VolumeX className="h-3 w-3" aria-hidden="true" />
              )}
            </span>
          </button>
        </div>

        <div className="mt-2 rounded-xl border border-line bg-canvas p-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-ink">Tono de alerta</p>
              <p className="text-xs text-ink-muted">
                Se usa cuando los avisos están activados.
              </p>
            </div>
          </div>
          <div
            role="radiogroup"
            aria-label="Tono de alerta"
            className="mt-2 space-y-1.5"
          >
            {SOUND_TONES.map((tone) => {
              const active = preferences.soundTone === tone.id;
              return (
                <button
                  key={tone.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={controlsDisabled}
                  onClick={() => {
                    playSound(tone.id);
                    void save({ soundTone: tone.id });
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors disabled:opacity-60 ${
                    active
                      ? 'border-brand bg-brand-soft'
                      : 'border-line bg-surface hover:border-brand/50 hover:bg-canvas-deep'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                      active
                        ? 'bg-brand text-ink'
                        : 'bg-canvas-deep text-ink-muted'
                    }`}
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink">
                      {tone.label}
                    </span>
                    <span className="block text-[11px] text-ink-muted">
                      {tone.description}
                    </span>
                  </span>
                  {active && (
                    <Check
                      className="h-4 w-4 shrink-0 text-brand-ink"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-ink-muted">
            Tocá un tono para escucharlo.
          </p>
        </div>
      </section>

      <section>
        <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-soft">
          <Moon className="h-3.5 w-3.5" aria-hidden="true" />
          Tema del panel
        </h3>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {THEME_OPTIONS.map((option) => {
            const Icon = option.icon;
            const active = preferences.theme === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                disabled={controlsDisabled}
                onClick={() => void save({ theme: option.id })}
                className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                  active
                    ? 'border-brand bg-brand-soft text-ink'
                    : 'border-line bg-canvas text-ink-soft hover:border-brand hover:text-ink'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {option.label}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11px] text-ink-muted">
          El menú y la carta públicos mantienen los colores del restaurante.
        </p>
      </section>

      <section>
        <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-soft">
          <Globe className="h-3.5 w-3.5" aria-hidden="true" />
          Idioma
        </h3>
        <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-line bg-canvas p-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">
              Idioma de la interfaz
            </p>
            <p className="text-xs text-ink-muted">
              Pronto vas a poder elegir más idiomas.
            </p>
          </div>
          <select
            value={preferences.language}
            disabled={controlsDisabled}
            onChange={(event) =>
              void save({
                language: event.target.value as LanguagePreference,
              })
            }
            aria-label="Idioma de la interfaz"
            className="rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-ink disabled:opacity-60"
          >
            {APP_LANGUAGES.map((language) => (
              <option key={language.id} value={language.id}>
                {language.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-danger-soft px-3 py-2 text-xs font-medium text-rose-700"
        >
          {error}
        </p>
      )}

      <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted">
        {saving ? (
          <>
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            Guardando…
          </>
        ) : loaded ? (
          <>
            <Check className="h-3 w-3" aria-hidden="true" />
            Guardado
          </>
        ) : (
          'Cargando…'
        )}
      </span>
    </div>
  );
}
