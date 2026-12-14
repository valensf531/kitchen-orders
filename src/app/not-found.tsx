import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-md rounded-panel border border-line bg-surface p-6 text-center shadow-soft">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-strong">
          Página no encontrada
        </p>
        <h1 className="mt-2 text-2xl font-black tracking-tight text-ink">
          Esta página no existe
        </h1>
        <p className="mt-2 text-sm text-ink-soft">
          Revisá el enlace o volvé al panel para seguir operando.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex rounded-field bg-positive px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700"
        >
          Ir al panel
        </Link>
      </div>
    </div>
  );
}
