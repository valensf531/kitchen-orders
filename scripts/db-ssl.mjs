/* Configuración TLS compartida por los scripts de operación (migrate,
   create-owner, seed, imágenes). Espejo de src/lib/db.ts: la verificación
   del certificado está activa por defecto; DATABASE_SSL_CA permite CAs
   propias y DATABASE_SSL_NO_VERIFY=1 es solo una salida de desarrollo. */
export function sslFor(url) {
  if (/[?&]sslmode=(disable|allow|prefer)\b/i.test(url)) return undefined;
  const needsSsl =
    /[?&]sslmode=(require|verify-ca|verify-full)\b/i.test(url) ||
    url.includes('neon.tech');
  if (!needsSsl) return undefined;
  const ca = process.env.DATABASE_SSL_CA?.replace(/\\n/g, '\n').trim();
  return {
    rejectUnauthorized: process.env.DATABASE_SSL_NO_VERIFY !== '1',
    ...(ca ? { ca } : {}),
  };
}
