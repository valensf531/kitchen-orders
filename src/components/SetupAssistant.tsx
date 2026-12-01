'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  ListChecks,
  Loader2,
  MapPin,
  QrCode,
  RefreshCw,
  Store,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { SidebarSection } from './Sidebar';
import type { ConfigTab } from './SettingsPage';

export type SetupTarget =
  | { section: 'settings'; tab: ConfigTab }
  | { section: 'dining'; zone: string };

interface SetupStatus {
  branding: { name: string; hasLogo: boolean };
  zones: { slug: string; name: string }[];
  counts: {
    zones: number;
    tables: number;
    categories: number;
    items: number;
    availableItems: number;
    staff: number;
  };
  publicBaseUrl: string;
}

interface SetupStep {
  id: 'brand' | 'zones' | 'tables' | 'menu' | 'qr' | 'staff';
  title: string;
  description: string;
  instructions: string[];
  tip?: string;
  done: boolean;
  optional: boolean;
  Icon: LucideIcon;
  actionLabel: string;
  target: SetupTarget;
}

interface SetupAssistantProps {
  activeSection: SidebarSection;
  onNavigate: (target: SetupTarget) => void;
}

function buildSteps(status: SetupStatus): SetupStep[] {
  const firstZone = status.zones[0];
  return [
    {
      id: 'brand',
      title: 'Marca del local',
      description:
        'Así van a reconocer tu restaurante en el menú, el login y las tarjetas QR.',
      instructions: [
        'Escribí el nombre del restaurante.',
        'Subí el logo si tenés (PNG o JPG).',
        'Revisá la moneda y la zona horaria.',
        'Tocá “Guardar marca”.',
      ],
      tip: 'El logo se usa en el login, la PWA y las tarjetas que se pegan en las mesas.',
      done: Boolean(status.branding.name),
      optional: false,
      Icon: Store,
      actionLabel: 'Configurar marca',
      target: { section: 'settings', tab: 'brand' },
    },
    {
      id: 'zones',
      title: 'Zonas del salón',
      description:
        'Las zonas agrupan mesas por ambiente: salón, terraza, barra o primer piso.',
      instructions: [
        'Entrá a Configuración → Local.',
        'Creá al menos una zona.',
        'Usá nombres claros para encontrarlas rápido.',
      ],
      tip: 'Si tenés un solo ambiente, creá una zona llamada “Salón”.',
      done: status.counts.zones > 0,
      optional: false,
      Icon: MapPin,
      actionLabel: 'Crear zonas',
      target: { section: 'settings', tab: 'zones' },
    },
    {
      id: 'tables',
      title: 'Mesas',
      description:
        'Cada mesa tiene su propio QR. El cliente escanea y el pedido llega a Cocina con la mesa correcta.',
      instructions: [
        'Abrí la zona que creaste.',
        'Tocá “Nueva Mesa”.',
        'Asignale número, forma y cantidad de sillas.',
        'Repetí para todas las mesas del local.',
      ],
      tip: 'Podés empezar con una mesa para probar el flujo y después agregar el resto.',
      done: status.counts.tables > 0,
      optional: false,
      Icon: LayoutGrid,
      actionLabel: firstZone ? 'Agregar mesas' : 'Crear una zona primero',
      target: firstZone
        ? { section: 'dining', zone: firstZone.slug }
        : { section: 'settings', tab: 'zones' },
    },
    {
      id: 'menu',
      title: 'Menú y precios',
      description:
        'Lo que cargues acá es lo que los clientes ven en la carta pública y en el menú QR.',
      instructions: [
        'Creá al menos una categoría (ej. Milanesas).',
        'Agregá un producto con su precio.',
        'Sumá foto, descripción o etiquetas si querés.',
        'Dejá el producto disponible para que se vea.',
      ],
      tip: 'Con una categoría y un producto ya podés probar el circuito completo.',
      done: status.counts.categories > 0 && status.counts.availableItems > 0,
      optional: false,
      Icon: UtensilsCrossed,
      actionLabel: 'Armar menú',
      target: { section: 'settings', tab: 'menu' },
    },
    {
      id: 'qr',
      title: 'QR de mesas',
      description:
        'Descargá las tarjetas de cada mesa, plastificalas y pegalas donde el cliente las vea.',
      instructions: [
        'Entrá a Configuración → QRs.',
        'Verificá que el dominio público sea el correcto.',
        'Descargá o imprimí las tarjetas.',
        'Pegá cada QR en su mesa.',
      ],
      tip: 'Antes de imprimir, escaneá un QR de prueba con un celular.',
      done: status.counts.tables > 0 && Boolean(status.publicBaseUrl),
      optional: false,
      Icon: QrCode,
      actionLabel: 'Revisar QRs',
      target: { section: 'settings', tab: 'qrs' },
    },
    {
      id: 'staff',
      title: 'Personal',
      description:
        'Cada persona entra con su propia cuenta y ve solo las secciones que necesita.',
      instructions: [
        'Agregá vendedores para Salón y Caja.',
        'Agregá cocineros para la pantalla de Cocina.',
        'Compartiles la contraseña generada.',
      ],
      tip: 'Si atendés vos solo, este paso es opcional.',
      done: status.counts.staff > 0,
      optional: true,
      Icon: Users,
      actionLabel: 'Agregar personal',
      target: { section: 'settings', tab: 'staff' },
    },
  ];
}

function firstPendingIndex(steps: SetupStep[]): number {
  const index = steps.findIndex((step) => !step.optional && !step.done);
  return index >= 0 ? index : 0;
}

export function SetupAssistant({ activeSection, onNavigate }: SetupAssistantProps) {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const autoOpenCheckedRef = useRef(false);

  const load = useCallback(async (): Promise<SetupStatus | null> => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/setup', { cache: 'no-store' });
      if (!response.ok) {
        setError('No se pudo cargar el estado de configuración.');
        return null;
      }
      const data = (await response.json()) as SetupStatus;
      setStatus(data);
      return data;
    } catch {
      setError('Error de red al cargar el estado de configuración.');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [activeSection, load]);

  useEffect(() => {
    if (!status || autoOpenCheckedRef.current) return;
    autoOpenCheckedRef.current = true;
    const list = buildSteps(status);
    const required = list.filter((step) => !step.optional);
    if (required.every((step) => step.done)) return;
    setActiveIndex(firstPendingIndex(list));
    setOpen(true);
  }, [status]);

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [open]);

  const steps = status ? buildSteps(status) : [];
  const required = steps.filter((step) => !step.optional);
  const completed = required.filter((step) => step.done).length;
  const total = required.length;
  const pending = total - completed;
  const complete = total > 0 && pending === 0;
  const activeStep = steps[activeIndex] ?? steps[0];
  const ActiveIcon = activeStep?.Icon ?? ListChecks;
  const activeRequiredIndex = activeStep
    ? required.findIndex((step) => step.id === activeStep.id)
    : -1;
  const nextRequired = required.find((step) => !step.done);
  const nextNumber = nextRequired
    ? required.findIndex((step) => step.id === nextRequired.id) + 1
    : 0;
  const progress = total > 0 ? Math.round((completed / total) * 100) : 0;

  const openChecklist = async () => {
    setOpen(true);
    const data = await load();
    if (data) setActiveIndex(firstPendingIndex(buildSteps(data)));
  };

  const goTo = (target: SetupTarget) => {
    onNavigate(target);
    setOpen(false);
  };

  if (!status) {
    if (!open) return null;
  }

  return (
    <>
      {status && !complete && (
        <section
          aria-label="Primeros pasos"
          className="mx-4 mt-4 rounded-2xl border border-brand/30 bg-surface p-4 shadow-soft sm:mx-6"
        >
          <div className="flex flex-wrap items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
              <ListChecks className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-ink">
                Primeros pasos
              </p>
              <h2 className="mt-0.5 text-base font-bold text-ink">
                Terminá de configurar tu restaurante
              </h2>
              <p className="mt-1 text-sm text-ink-soft">
                {nextRequired
                  ? `Paso ${nextNumber} de ${total}: ${nextRequired.title}.`
                  : 'Todo listo para operar.'}
              </p>
              <div className="mt-3 flex items-center gap-3">
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={total}
                  aria-valuenow={completed}
                  aria-label="Progreso de configuración"
                  className="h-1.5 w-full max-w-xs rounded-full bg-line"
                >
                  <div
                    className="h-full rounded-full bg-brand transition-[width]"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <span className="text-xs font-bold tabular-nums text-ink-soft">
                  {completed}/{total}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void openChecklist()}
                className="rounded-lg bg-ink px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#292524]"
              >
                Continuar tutorial
              </button>
            </div>
          </div>
        </section>
      )}

      {open && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/50 backdrop-blur-sm sm:items-center sm:p-4"
          role="presentation"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="setup-title"
            className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-surface shadow-2xl sm:max-w-2xl sm:rounded-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-surface p-5">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
                  <ListChecks className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 id="setup-title" className="text-lg font-bold text-ink">
                    Tutorial de configuración
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-soft">
                    {complete
                      ? 'Configuración completa. Ya podés operar.'
                      : `${completed} de ${total} pasos completados.`}
                  </p>
                  <div
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={total}
                    aria-valuenow={completed}
                    aria-label="Progreso de configuración"
                    className="mt-2 h-1.5 w-40 rounded-full bg-line"
                  >
                    <div
                      className="h-full rounded-full bg-brand transition-[width]"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void load()}
                  disabled={loading}
                  aria-label="Actualizar estado del tutorial"
                  title="Actualizar"
                  className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-canvas-deep hover:text-ink-soft disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Cerrar tutorial"
                  className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-canvas-deep hover:text-ink-soft"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="p-5">
              {loading && !status ? (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-ink-soft">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Cargando estado…
                </div>
              ) : !status && error ? (
                <div
                  role="alert"
                  className="rounded-xl border border-danger/30 bg-danger-soft p-4 text-sm text-rose-700"
                >
                  <p className="flex items-center gap-2 font-semibold">
                    <AlertCircle className="h-4 w-4" aria-hidden="true" />
                    {error}
                  </p>
                  <button
                    type="button"
                    onClick={() => void load()}
                    className="mt-3 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink-soft hover:bg-canvas-deep"
                  >
                    Reintentar
                  </button>
                </div>
              ) : !status || !activeStep ? null : (
                <>
                  {error && (
                    <div
                      role="alert"
                      className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
                    >
                      {error}
                    </div>
                  )}

                  {complete && (
                    <div className="mb-4 flex items-start gap-2 rounded-xl border border-positive/30 bg-positive-soft p-3 text-sm text-positive">
                      <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <p>
                        <span className="font-bold">Todo listo.</span> Ya podés recibir
                        pedidos y mostrar la carta.
                      </p>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-[175px_minmax(0,1fr)]">
                    <nav
                      className="hidden space-y-1 sm:block"
                      aria-label="Pasos del tutorial"
                    >
                      {steps.map((step, index) => {
                        const Icon = step.Icon;
                        const isActive = index === activeIndex;
                        return (
                          <button
                            key={step.id}
                            type="button"
                            onClick={() => setActiveIndex(index)}
                            aria-current={isActive ? 'step' : undefined}
                            className={`flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left text-xs transition-colors ${
                              isActive
                                ? 'bg-canvas-deep text-ink'
                                : 'text-ink-soft hover:bg-canvas-deep'
                            }`}
                          >
                            <span
                              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                                step.done
                                  ? 'bg-positive-soft text-positive'
                                  : 'border border-line bg-surface text-ink-muted'
                              }`}
                            >
                              {step.done ? (
                                <Check className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Icon className="h-3 w-3" aria-hidden="true" />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-semibold">
                                {step.title}
                              </span>
                              {step.optional && (
                                <span className="text-[9px] font-bold uppercase tracking-wide text-ink-muted">
                                  Opcional
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </nav>

                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-ink">
                        {activeStep.optional
                          ? 'Paso opcional'
                          : `Paso ${activeRequiredIndex + 1} de ${total}`}
                      </p>
                      <div className="mt-2 flex items-start gap-3">
                        <span
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                            activeStep.done
                              ? 'bg-positive-soft text-positive'
                              : 'bg-brand-soft text-brand-ink'
                          }`}
                        >
                          <ActiveIcon className="h-5 w-5" aria-hidden="true" />                        </span>
                        <div className="min-w-0">
                          <h3 className="text-lg font-bold text-ink">
                            {activeStep.title}
                          </h3>
                          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                            {activeStep.description}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 rounded-xl border border-line bg-canvas p-3">
                        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-muted">
                          Para completar este paso
                        </p>
                        <ol className="mt-2 space-y-2">
                          {activeStep.instructions.map((instruction, index) => (
                            <li
                              key={instruction}
                              className="flex items-start gap-2 text-sm leading-relaxed text-ink-soft"
                            >
                              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[10px] font-bold text-brand-ink">
                                {index + 1}
                              </span>
                              <span>{instruction}</span>
                            </li>
                          ))}
                        </ol>
                      </div>

                      {activeStep.tip && (
                        <p className="mt-3 rounded-lg bg-canvas-deep px-3 py-2 text-xs leading-relaxed text-ink-soft">
                          <span className="font-semibold text-ink">Tip:</span>{' '}
                          {activeStep.tip}
                        </p>
                      )}

                      {activeStep.id === 'qr' && !status.publicBaseUrl && (
                        <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
                          <AlertCircle
                            className="mt-0.5 h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          El dominio público no está configurado. Antes de imprimir QRs,
                          pedile al administrador del sistema que configure{' '}
                          <code className="font-mono">NEXT_PUBLIC_BASE_URL</code>.
                        </p>
                      )}

                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-wide ${
                            activeStep.done
                              ? 'bg-positive-soft text-positive'
                              : activeStep.optional
                                ? 'bg-canvas-deep text-ink-muted'
                                : 'bg-brand-soft text-brand-ink'
                          }`}
                        >
                          {activeStep.done
                            ? 'Completado'
                            : activeStep.optional
                              ? 'Opcional'
                              : 'Pendiente'}
                        </span>
                        <button
                          type="button"
                          onClick={() => goTo(activeStep.target)}
                          className="ml-auto inline-flex items-center gap-1 rounded-lg bg-ink px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#292524]"
                        >
                          {activeStep.done ? 'Revisar sección' : activeStep.actionLabel}
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      {activeStep.id === 'brand' && (
                        <div className="mt-4 rounded-xl border border-line bg-canvas p-3">
                          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-muted">
                            Cómo se usa el panel
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-ink-soft">
                            Cocina recibe pedidos, Salón gestiona mesas, Caja cobra y
                            Estadísticas muestra las ventas. Podés moverte entre secciones
                            desde el menú lateral.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 border-t border-line bg-canvas p-4">
              <button
                type="button"
                onClick={() => setActiveIndex((index) => Math.max(0, index - 1))}
                disabled={activeIndex <= 0}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink-soft transition-colors hover:bg-canvas-deep disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Anterior
              </button>
              <span className="flex-1 text-center text-[11px] font-semibold text-ink-muted">
                {activeStep?.optional
                  ? 'Opcional'
                  : activeStep
                    ? `${activeRequiredIndex + 1} de ${total}`
                    : ''}
              </span>
              {activeStep && activeIndex < steps.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setActiveIndex((index) => index + 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink-soft transition-colors hover:bg-canvas-deep"
                >
                  Siguiente
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg bg-ink px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#292524]"
                >
                  {complete ? 'Finalizar' : 'Cerrar'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
