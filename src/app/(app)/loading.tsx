export default function AppLoading() {
  return (
    <div className="min-h-screen bg-canvas">
      <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 p-6">
        <div className="h-16 w-16 animate-pulse rounded-2xl bg-line" />
        <div className="h-4 w-32 animate-pulse rounded-full bg-line" />
        <p className="text-sm font-medium text-ink-muted">Cargando…</p>
      </div>
    </div>
  );
}
