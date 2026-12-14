/*
 * Rate limit en memoria por instancia (serverless). Detiene spam básico;
 * en producción conviene complementarlo con WAF (p. ej. Vercel Firewall)
 * o un store compartido (Upstash Redis) si el spam persiste.
 */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
let callsSinceCleanup = 0;

function purgeExpired(now: number) {
  for (const [bucketKey, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(bucketKey);
  }
  callsSinceCleanup = 0;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAfterMs: number;
}

/* Chequea y consume un intento. `remaining` nunca baja de 0. */
export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();

  /* Limpieza oportunista: por umbral o cada ~200 llamadas. */
  callsSinceCleanup += 1;
  if (buckets.size > 1000 || callsSinceCleanup >= 200) purgeExpired(now);

  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    const resetAt = now + windowMs;
    buckets.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: Math.max(0, limit - 1), resetAfterMs: windowMs };
  }

  bucket.count += 1;
  const allowed = bucket.count <= limit;
  return {
    allowed,
    remaining: Math.max(0, limit - bucket.count),
    resetAfterMs: Math.max(0, bucket.resetAt - now),
  };
}

import { getSql } from '@/lib/db';

/* Devuelve true si el pedido entra dentro del límite (compatibilidad). */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  return checkRateLimit(key, limit, windowMs).allowed;
}

let dbCallsSinceCleanup = 0;

/*
 * Rate limit compartido entre réplicas/procesos usando PostgreSQL. Si la
 * base falla, cae al limitador en memoria para no bloquear la operación.
 */
export async function checkRateLimitDb(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  try {
    const sql = getSql();
    const rows = await sql<{ count: number; reset_at: Date | string }>`
      INSERT INTO rate_limits (key, count, reset_at)
      VALUES (${key}, 1, NOW() + (${windowMs} * INTERVAL '1 millisecond'))
      ON CONFLICT (key) DO UPDATE SET
        count = CASE
          WHEN rate_limits.reset_at <= NOW() THEN 1
          ELSE rate_limits.count + 1
        END,
        reset_at = CASE
          WHEN rate_limits.reset_at <= NOW()
            THEN NOW() + (${windowMs} * INTERVAL '1 millisecond')
          ELSE rate_limits.reset_at
        END
      RETURNING count, reset_at
    `;
    const row = rows[0];
    if (!row) throw new Error('rate limit insert returned no rows');

    dbCallsSinceCleanup += 1;
    if (dbCallsSinceCleanup >= 500) {
      dbCallsSinceCleanup = 0;
      void sql`
        DELETE FROM rate_limits WHERE reset_at < NOW() - INTERVAL '1 hour'
      `.catch(() => undefined);
    }

    const resetAt = row.reset_at instanceof Date ? row.reset_at : new Date(row.reset_at);
    return {
      allowed: Number(row.count) <= limit,
      remaining: Math.max(0, limit - Number(row.count)),
      resetAfterMs: Math.max(0, resetAt.getTime() - Date.now()),
    };
  } catch {
    return checkRateLimit(key, limit, windowMs);
  }
}
