'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="es">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#fffbf7', color: '#1c1917' }}>
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.5rem',
          }}
        >
          <div
            style={{
              maxWidth: '28rem',
              width: '100%',
              textAlign: 'center',
              background: '#ffffff',
              border: '1px solid #efe3d2',
              borderRadius: '1.25rem',
              padding: '1.5rem',
            }}
          >
            <h1 style={{ fontSize: '1.25rem', fontWeight: 900, margin: 0 }}>
              No pudimos cargar la aplicación
            </h1>
            <p style={{ color: '#57534e', fontSize: '0.875rem', marginTop: '0.5rem' }}>
              Recargá la página. Si el problema sigue, contactá al administrador.
            </p>
            <button
              type="button"
              onClick={reset}
              style={{
                marginTop: '1.25rem',
                width: '100%',
                padding: '0.75rem 1rem',
                borderRadius: '0.875rem',
                border: 0,
                background: '#059669',
                color: '#ffffff',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Reintentar
            </button>
            {error.digest && (
              <p style={{ color: '#a8a29e', fontSize: '0.6875rem', marginTop: '1rem' }}>
                Código: {error.digest}
              </p>
            )}
          </div>
        </div>
      </body>
    </html>
  );
}
