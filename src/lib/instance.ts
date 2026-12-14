import { getSql } from '@/lib/db';
import { logWarn } from '@/lib/log';

/*
 * Contrato multi-tenant: una base de datos = un restaurante.
 *
 * El restaurante de la instancia se fija explícitamente con
 * PUBLIC_RESTAURANT_ID (recomendado en producción). Si no está definido, se
 * intenta inferir sin mezclar datos:
 *   1. un único dueño admin;
 *   2. si hay varios (p. ej. base de desarrollo con cuentas de prueba), el
 *      único dueño con logo propio;
 *   3. el único dueño con configuración guardada;
 *   4. el dueño más antiguo, que es la instancia original.
 * Nunca se elige por datos de otro dueño: solo se lee la tabla de marca.
 */
const CACHE_TTL_MS = 60_000;

let cached: { value: string | null; at: number } | null = null;

export async function getInstanceRestaurantId(): Promise<string | null> {
  const configured = process.env.PUBLIC_RESTAURANT_ID?.trim();
  if (configured) return configured;

  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  const sql = getSql();
  const owners = await sql<{ id: string }>`
    SELECT id FROM "user"
    WHERE "ownerId" IS NULL AND role = 'admin'
    ORDER BY "createdAt" ASC
  `;

  let value: string | null = null;
  let reason = 'sin dueños';

  if (owners.length === 1) {
    value = String(owners[0].id);
    reason = 'único dueño admin';
  } else if (owners.length > 1) {
    const ownerIds = owners.map((owner) => String(owner.id));
    const settings = await sql<{ user_id: string; logo_url: string | null }>`
      SELECT user_id, logo_url FROM restaurant_settings
      WHERE user_id = ANY(${ownerIds})
    `;
    const branded = settings.filter(
      (row) => typeof row.logo_url === 'string' && row.logo_url.length > 0,
    );

    if (branded.length === 1) {
      value = String(branded[0].user_id);
      reason = 'único dueño con logo';
    } else if (settings.length === 1) {
      value = String(settings[0].user_id);
      reason = 'único dueño con configuración';
    } else {
      value = String(owners[0].id);
      reason = 'dueño más antiguo';
    }

    logWarn(
      'instance.restaurantId',
      'Hay más de un dueño admin en la base. Se infirió el restaurante de la instancia; definí PUBLIC_RESTAURANT_ID para fijarlo explícitamente.',
      { owners: owners.length, reason },
    );
  }

  cached = { value, at: Date.now() };
  return value;
}

export type ResolvedRestaurant =
  | { ok: true; restaurantId: string }
  | { ok: false; error: string; status: 404 };

/* Valida el `restaurant` que viene por query/body contra la instancia. */
export async function resolvePublicRestaurantId(
  requested?: string | null,
): Promise<ResolvedRestaurant> {
  const restaurantId = await getInstanceRestaurantId();
  if (!restaurantId) {
    return {
      ok: false,
      error: 'Todavía no hay un menú público configurado',
      status: 404,
    };
  }
  if (requested && requested !== restaurantId) {
    return { ok: false, error: 'Restaurante no encontrado', status: 404 };
  }
  return { ok: true, restaurantId };
}
