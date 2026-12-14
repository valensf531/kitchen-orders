import { getSql, withTransaction } from '@/lib/db';
import { hashPassword } from 'better-auth/crypto';
import { randomUUID } from 'node:crypto';

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  role: 'staff' | 'kitchen';
  createdAt: string;
}

type UserRow = {
  id: string;
  name: string;
  email: string;
  role: string | null;
  ownerId: string | null;
  createdAt: string;
};

/* Personal vinculado al restaurante (cuentas cuya ownerId sos vos). */
export async function listStaff(ownerId: string): Promise<StaffUser[]> {
  const sql = getSql();
  const rows = await sql`
    SELECT id, name, email, role, "createdAt" as "createdAt"
    FROM "user"
    WHERE "ownerId" = ${ownerId}
    ORDER BY "createdAt" ASC
  `;
  return (rows as { id: string; name: string; email: string; role: string | null; createdAt: string }[]).map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role === 'kitchen' ? 'kitchen' : 'staff',
    createdAt: row.createdAt,
  }));
}

export interface RestaurantWorker {
  id: string;
  name: string;
  role: 'admin' | 'staff' | 'kitchen';
}

/* Dueño + personal vinculado: quiénes pueden operar este restaurante.
   Se usa para el perfil por trabajador de Estadísticas. */
export async function listRestaurantWorkers(ownerId: string): Promise<RestaurantWorker[]> {
  const sql = getSql();
  const rows = await sql`
    SELECT id, name, role
    FROM "user"
    WHERE id = ${ownerId} OR "ownerId" = ${ownerId}
    ORDER BY CASE WHEN id = ${ownerId} THEN 0 ELSE 1 END, name ASC
  `;
  return (rows as { id: string; name: string; role: string | null }[]).map((row) => ({
    id: row.id,
    name: row.name,
    role: row.role === 'kitchen' ? 'kitchen' : row.role === 'staff' ? 'staff' : 'admin',
  }));
}

export async function findByEmail(email: string): Promise<UserRow | undefined> {
  const sql = getSql();
  const rows = await sql`
    SELECT id, name, email, role, "ownerId", "createdAt"
    FROM "user"
    WHERE lower(email) = ${email.toLowerCase()}
    LIMIT 1
  `;
  if (rows.length === 0) return undefined;
  const row = rows[0] as { id: string; name: string; email: string; role: string | null; ownerId: string | null; createdAt: string };
  return { id: row.id, name: row.name, email: row.email, role: row.role, ownerId: row.ownerId, createdAt: row.createdAt };
}

/* Vincula una cuenta existente como personal (conserva su login). */
export async function linkStaff(
  userId: string,
  ownerId: string,
  role: 'staff' | 'kitchen' = 'staff',
): Promise<void> {
  await withTransaction(async (sql) => {
    await sql`
      UPDATE "user" SET role = ${role}, "ownerId" = ${ownerId} WHERE id = ${userId}
    `;
    /* Sesiones previas fuera: el vínculo rige desde el próximo request. */
    await sql`DELETE FROM session WHERE "userId" = ${userId}`;
  });
}

/* Borra solo las sesiones (p. ej. la auto-creada al dar de alta personal). */
export async function deleteStaffSessionsOnly(userId: string): Promise<void> {
  const sql = getSql();
  await sql`DELETE FROM session WHERE "userId" = ${userId}`;
}

/* Crea un usuario con cuenta de contraseña directo por SQL, SIN sesión:
   no toca cookies (a diferencia de signUpEmail, que desloguearía al admin
   que da el alta por el plugin nextCookies). El email se guarda en
   minúsculas como hace better-auth. Lanza 23505 si el email ya existe. */
export async function createUserWithPassword(input: {
  name: string;
  email: string;
  password: string;
  role: 'admin' | 'staff' | 'kitchen';
  ownerId: string | null;
}): Promise<{ id: string; name: string; email: string }> {
  const id = randomUUID().replace(/-/g, '');
  const now = new Date().toISOString();
  const email = input.email.trim().toLowerCase();
  const hash = await hashPassword(input.password);
  const accountId = randomUUID().replace(/-/g, '');
  await withTransaction(async (sql) => {
    await sql`
      INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role, "ownerId")
      VALUES (${id}, ${input.name}, ${email}, false, ${now}, ${now}, ${input.role}, ${input.ownerId})
    `;
    await sql`
      INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
      VALUES (${accountId}, ${id}, 'credential', ${id}, ${hash}, ${now}, ${now})
    `;
  });
  return { id, name: input.name, email };
}

/* Cambia el rol de un miembro del personal del restaurante. */
export async function setStaffRole(
  userId: string,
  ownerId: string,
  role: 'staff' | 'kitchen',
): Promise<boolean> {
  const sql = getSql();
  const rows = await sql`
    UPDATE "user"
    SET role = ${role}, "updatedAt" = CURRENT_TIMESTAMP
    WHERE id = ${userId} AND "ownerId" = ${ownerId}
    RETURNING id
  `;
  return rows.length > 0;
}

/* Resetea la contraseña de un miembro y cierra sus sesiones abiertas. */
export async function setStaffPassword(
  userId: string,
  ownerId: string,
  password: string,
): Promise<boolean> {
  const hash = await hashPassword(password);
  const now = new Date().toISOString();
  return withTransaction(async (sql) => {
    const existing = await sql`
      SELECT id FROM "user" WHERE id = ${userId} AND "ownerId" = ${ownerId} LIMIT 1
    `;
    if (existing.length === 0) return false;

    await sql`
      UPDATE account
      SET password = ${hash}, "updatedAt" = ${now}
      WHERE "userId" = ${userId} AND "providerId" = 'credential'
    `;
    await sql`DELETE FROM session WHERE "userId" = ${userId}`;
    return true;
  });
}

/* Quita el acceso: borra sesiones, cuentas y usuario (cascada manual). */
export async function deleteStaff(userId: string, ownerId: string): Promise<boolean> {
  return withTransaction(async (sql) => {
    const existing = await sql`
      SELECT id FROM "user" WHERE id = ${userId} AND "ownerId" = ${ownerId} LIMIT 1
    `;
    if (existing.length === 0) return false;
    await sql`DELETE FROM session WHERE "userId" = ${userId}`;
    await sql`DELETE FROM account WHERE "userId" = ${userId}`;
    await sql`DELETE FROM "user" WHERE id = ${userId} AND "ownerId" = ${ownerId}`;
    return true;
  });
}
