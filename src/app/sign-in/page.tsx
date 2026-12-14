'use client';

import { useState } from 'react';
import Link from 'next/link';
import { signIn } from '@/lib/auth-client';
import { useInstanceBranding } from '@/hooks/use-instance-branding';
import {
  ArrowRight,
  Banknote,
  ChefHat,
  CircleAlert,
  Clock3,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LockKeyhole,
  Mail,
  QrCode,
  ShieldCheck,
  UtensilsCrossed,
} from 'lucide-react';

const ROLES = [
  { icon: ChefHat, label: 'Cocina' },
  { icon: UtensilsCrossed, label: 'Salón' },
  { icon: Banknote, label: 'Caja' },
];

export default function SignInPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const branding = useInstanceBranding();
  const brandName = branding.name || 'Restaurante';
  const brandInitial = brandName.charAt(0).toUpperCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const result = await signIn.email({ email, password, callbackURL: '/' });
      if (result.error) {
        setError(result.error.message || 'No pudimos iniciar sesión con esos datos');
        setIsLoading(false);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
      window.location.href = '/';
    } catch {
      setError('No pudimos iniciar sesión. Revisá tu conexión e intentá de nuevo.');
      setIsLoading(false);
    }
  };

  return (
    <div className="relative min-h-dvh bg-canvas lg:grid lg:grid-cols-[1.08fr_1fr]">
      {/* Panel de marca */}
      <aside className="relative overflow-hidden bg-ink px-6 pb-10 pt-8 text-[#f7f1e8] sm:px-10 lg:flex lg:min-h-dvh lg:flex-col lg:justify-between lg:px-14 lg:py-12">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-brand/20 blur-3xl" />
          <div className="absolute -bottom-24 -right-16 h-80 w-80 rounded-full bg-positive/10 blur-3xl" />
          <div
            className="absolute inset-0 opacity-[0.06]"
            style={{
              backgroundImage:
                'linear-gradient(rgba(255,255,255,0.35) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.35) 1px, transparent 1px)',
              backgroundSize: '46px 46px',
            }}
          />
        </div>

        <div className="relative">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#fff8ec] p-1 shadow-lg shadow-black/20">
              {branding.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- logo del local (data URL o externo); next/image no aplica.
                <img
                  src={branding.logoUrl}
                  alt={brandName}
                  className="h-9 w-9 rounded-xl object-contain"
                />
              ) : (
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-lg font-black text-ink">
                  {brandInitial}
                </span>
              )}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[10px] font-bold uppercase tracking-[0.24em] text-brand">{brandName}</p>
              <p className="text-sm font-medium text-white/60">Gestión de pedidos</p>
            </div>
          </div>

          <div className="signin-rise mt-12 max-w-xl lg:mt-16">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-surface/5 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white/70">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-positive opacity-60 motion-reduce:animate-none" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-positive" />
              </span>
              Servicio en tiempo real
            </p>
            <p className="font-display mt-6 text-4xl leading-[1.03] text-[#fff8ec] sm:text-5xl lg:text-[3.9rem]">
              El servicio empieza
              <span className="block italic text-brand">acá.</span>
            </p>
            <p className="mt-5 max-w-md text-sm leading-relaxed text-white/65 sm:text-base">
              Cocina, salón y caja conectados. Menos idas y vueltas, más mesas atendidas.
            </p>
          </div>

          {/* Comanda ilustrativa */}
          <div
            aria-hidden="true"
            className="signin-rise relative mt-10 hidden max-w-md sm:block lg:mt-14"
            style={{ animationDelay: '120ms' }}
          >
            <div className="rotate-[-2deg] rounded-2xl bg-[#fff8ec] p-5 text-ink shadow-2xl shadow-black/30 ring-1 ring-black/5">
              <div className="flex items-start justify-between border-b border-dashed border-line pb-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-brand-ink">
                    Comanda
                  </p>
                  <p className="font-display mt-1 text-2xl leading-none">Mesa 04</p>
                </div>
              </div>
              <div className="mt-4 space-y-2.5 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-ink-soft">Milanesa napolitana</span>
                  <span className="font-semibold text-ink">x1</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-ink-soft">Limonada de la casa</span>
                  <span className="font-semibold text-ink">x2</span>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-dashed border-line pt-3 text-[11px] text-ink-soft">
                <span className="inline-flex items-center gap-1.5">
                  <Clock3 className="h-3.5 w-3.5" aria-hidden="true" /> Hace 12 min
                </span>
                <span className="font-semibold text-ink-soft">Salón · Cocina</span>
              </div>
            </div>
            <div className="font-display absolute -right-3 -top-5 rotate-6 rounded-lg border-2 border-brand/60 bg-[#fff8ec]/90 px-3 py-1 text-sm font-semibold text-brand-ink shadow-sm">
              Pedido listo
            </div>
          </div>
        </div>

        <div
          className="signin-rise relative mt-10 flex flex-wrap items-center gap-2 lg:mt-0"
          style={{ animationDelay: '180ms' }}
        >
          {ROLES.map(({ icon: Icon, label }) => (
            <span
              key={label}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-surface/5 px-3 py-1.5 text-[11px] font-semibold text-white/70"
            >
              <Icon className="h-3.5 w-3.5 text-brand" aria-hidden="true" /> {label}
            </span>
          ))}
        </div>
      </aside>

      {/* Formulario */}
      <main className="relative flex items-center justify-center px-5 py-10 sm:px-8 lg:min-h-dvh lg:px-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(at 100% 0%, rgba(245,158,11,0.14), transparent 45%), radial-gradient(at 0% 100%, rgba(5,150,105,0.08), transparent 45%)',
          }}
        />

        <div className="relative w-full max-w-[430px]">
          <div className="signin-rise">
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-brand-ink">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Acceso del equipo
            </p>
            <h1 className="font-display mt-3 text-4xl leading-[1.02] text-ink sm:text-[3.25rem]">
              Bienvenido
              <span className="block italic text-brand-strong">de nuevo.</span>
            </h1>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-ink-soft">
              Entrá con la cuenta que te dio el administrador del restaurante.
            </p>
          </div>

          <div
            className="signin-rise mt-8 rounded-[1.75rem] border border-line bg-surface/95 p-5 shadow-lift backdrop-blur sm:p-7"
            style={{ animationDelay: '90ms' }}
          >
            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              <div>
                <label htmlFor="email" className="field-label">
                  Correo electrónico
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                    aria-hidden="true"
                  />
                  <input
                    id="email"
                    name="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'signin-error' : undefined}
                    className="field pl-10 placeholder:text-ink-soft"
                    placeholder="tu@email.com"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-end justify-between gap-3">
                  <label
                    htmlFor="password"
                    className="block text-[13px] font-semibold text-ink-soft"
                  >
                    Contraseña
                  </label>
                  <span className="hidden pb-0.5 text-[11px] text-ink-soft sm:inline">
                    La que te dio el admin
                  </span>
                </div>
                <div className="relative">
                  <LockKeyhole
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                    aria-hidden="true"
                  />
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'signin-error' : undefined}
                    className="field pl-10 pr-12 placeholder:text-ink-soft"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-ink-muted transition-colors hover:text-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <p id="signin-error" role="alert" className="notice notice-danger">
                  <CircleAlert className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="group flex w-full items-center justify-between gap-4 rounded-field bg-ink px-5 py-4 text-sm font-bold text-white shadow-lift transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#292524] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="inline-flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-brand" aria-hidden="true" />
                  {isLoading ? 'Ingresando…' : 'Ingresar al panel'}
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-ink transition-transform duration-200 group-hover:translate-x-0.5">
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  )}
                </span>
              </button>
            </form>

            <div className="mt-6 flex items-center gap-3">
              <span className="h-px flex-1 bg-line" />
              <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-ink-soft">
                Cliente
              </span>
              <span className="h-px flex-1 bg-line" />
            </div>

            <Link
              href="/menu"
              className="group mt-3 flex items-center justify-between rounded-field border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink-soft transition-colors hover:border-brand/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong focus-visible:ring-offset-2"
            >
              <span className="inline-flex items-center gap-2">
                <QrCode className="h-4 w-4 text-brand-strong" aria-hidden="true" /> Soy cliente
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-soft transition-colors group-hover:text-brand-strong">
                Ver la carta <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Link>
          </div>

          <p
            className="signin-rise mt-6 text-center text-xs text-ink-soft"
            style={{ animationDelay: '150ms' }}
          >
            ¿Sin cuenta? Pedísela al administrador de tu restaurante.
          </p>
        </div>
      </main>
    </div>
  );
}
