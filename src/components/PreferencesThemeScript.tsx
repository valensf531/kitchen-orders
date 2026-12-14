import { PREFERENCES_STORAGE_KEY } from '@/lib/user-preferences';

/* Aplica el tema guardado antes del primer pintado para evitar el flash
   claro al abrir el panel. La preferencia real llega después desde la API. */
export function PreferencesThemeScript() {
  const script = `(function(){try{var raw=localStorage.getItem(${JSON.stringify(
    PREFERENCES_STORAGE_KEY,
  )});if(!raw)return;var prefs=JSON.parse(raw);var theme=prefs&&prefs.theme;var dark=theme==='dark'||(theme==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(dark){document.documentElement.classList.add('dark');document.documentElement.style.colorScheme='dark';}}catch(e){}})();`;

  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
