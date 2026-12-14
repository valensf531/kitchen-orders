'use client';

import Link from 'next/link';
import { useEffect } from 'react';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Error en el panel:', error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-md rounded-panel border border-line bg-surface p-6 text-center shadow-soft">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-strong">
          Algo salió mal
        </p>
        <h1 className="mt-2 text-xl font-black tracking-tight text-ink">
          No pudimos cargar el panel
        </h1>
        <p className="mt-2 text-sm text-ink-soft">
          Revisá la conexión e intentá de nuevo. Si el problema sigue, avisá al
          administrador.
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={reset}
            className="flex-1 rounded-field bg-positive px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-positive"
          >
            Reintentar
          </button>
          <Link
            href="/"
            className="flex-1 rounded-field border border-line px-4 py-2.5 text-sm font-semibold text-ink-soft transition-colors hover:bg-canvas-deep"
          >
            Volver al inicio
          </Link>
        </div>
        {error.digest && (
          <p className="mt-4 text-[11px] text-ink-muted">Código: {error.digest}</p>
        )}
      </div>
    </div>
  );
}
