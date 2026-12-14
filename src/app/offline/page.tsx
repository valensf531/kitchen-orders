import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Sin conexión',
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-md rounded-panel border border-line bg-surface p-6 text-center shadow-soft">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-strong">
          Sin conexión
        </p>
        <h1 className="mt-2 text-2xl font-black tracking-tight text-ink">
          No hay red en este momento
        </h1>
        <p className="mt-2 text-sm text-ink-soft">
          Los pedidos se sincronizan cuando vuelva la conexión. Revisá el Wi-Fi
          o los datos móviles del dispositivo e intentá de nuevo.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex rounded-field bg-positive px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700"
        >
          Reintentar
        </Link>
      </div>
    </div>
  );
}
