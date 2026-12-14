import { getSql, withTransaction, type Sql } from '@/lib/db';
import {
  DEFAULT_RESERVATION_DURATION,
  MAX_RESERVATION_DURATION,
  isReservationStatus,
  timeToMinutes,
} from '@/lib/reservations';
import type {
  Reservation,
  ReservationInput,
  ReservationStatus,
} from '@/types/reservation';
import { blocksTable } from '@/types/reservation';

type ReservationRow = {
  id: string;
  customer_name: string;
  customer_phone: string | null;
  party_size: number;
  reservation_date: string;
  reservation_time: string;
  duration_minutes: number;
  table_id: string;
  table_number: number;
  zone: string;
  status: string;
  notes: string | null;
  created_by: string | null;
  created_by_name: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
  created_at: string | Date;
  updated_at: string | Date;
};

const SELECT_FIELDS = `
  id,
  customer_name,
  customer_phone,
  party_size,
  to_char(reservation_date, 'YYYY-MM-DD') AS reservation_date,
  to_char(reservation_time, 'HH24:MI') AS reservation_time,
  duration_minutes,
  table_id,
  table_number,
  zone,
  status,
  notes,
  created_by,
  created_by_name,
  updated_by,
  updated_by_name,
  created_at,
  updated_at
`;

function toIsoString(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function mapRowToReservation(row: ReservationRow): Reservation {
  const status: ReservationStatus = isReservationStatus(row.status)
    ? row.status
    : 'confirmed';
  return {
    id: row.id,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    partySize: Number(row.party_size),
    date: row.reservation_date,
    time: row.reservation_time,
    durationMinutes: Number(row.duration_minutes) || DEFAULT_RESERVATION_DURATION,
    tableId: row.table_id,
    tableNumber: Number(row.table_number),
    zone: row.zone,
    notes: row.notes,
    status,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    updatedBy: row.updated_by,
    updatedByName: row.updated_by_name,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

export class ReservationOverlapError extends Error {
  readonly conflict: Reservation;

  constructor(conflict: Reservation) {
    super('La mesa ya tiene una reserva en ese horario.');
    this.name = 'ReservationOverlapError';
    this.conflict = conflict;
  }
}

export function buildReservationId(): string {
  const time = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0');
  return `RES-${time}-${rand}`;
}

/*
 * Serializa las reservas de una misma mesa/día dentro de la transacción:
 * dos requests concurrentes ya no pueden pasar el control de solapamiento
 * a la vez (check-then-insert). La clave es estable por restaurante+mesa+día.
 */
function reservationLockKey(
  userId: string,
  input: Pick<ReservationInput, 'tableId' | 'date'>,
): string {
  return `reservation:${userId}:${input.tableId}:${input.date}`;
}

class ReservationStore {
  async list(userId: string, from: string, to: string): Promise<Reservation[]> {
    const sql = getSql();
    const rows = await sql.query<ReservationRow>(
      `SELECT ${SELECT_FIELDS}
       FROM reservations
       WHERE user_id = $1
         AND reservation_date >= $2::date
         AND reservation_date <= $3::date
       ORDER BY reservation_date, reservation_time, created_at`,
      [userId, from, to],
    );
    return rows.map(mapRowToReservation);
  }

  async getById(userId: string, id: string): Promise<Reservation | undefined> {
    const sql = getSql();
    const rows = await sql.query<ReservationRow>(
      `SELECT ${SELECT_FIELDS}
       FROM reservations
       WHERE user_id = $1 AND id = $2
       LIMIT 1`,
      [userId, id],
    );
    return rows[0] ? mapRowToReservation(rows[0]) : undefined;
  }

  /* Solapamiento sobre la misma mesa y fecha. Sólo bloquean las reservas
     vigentes (confirmada o en mesa); canceladas y no-shows liberan la mesa. */
  async findConflict(
    userId: string,
    input: Pick<
      ReservationInput,
      'tableId' | 'date' | 'time' | 'durationMinutes'
    >,
    excludeId?: string,
    db?: Sql,
  ): Promise<Reservation | undefined> {
    const startMinutes = timeToMinutes(input.time);
    if (startMinutes === null) return undefined;
    const endMinutes = startMinutes + input.durationMinutes;

    const sql = db ?? getSql();
    const rows = await sql.query<ReservationRow>(
      `SELECT ${SELECT_FIELDS}
       FROM reservations
       WHERE user_id = $1
         AND table_id = $2
         AND reservation_date = $3::date
         AND status IN ('confirmed', 'seated')
         AND (EXTRACT(EPOCH FROM reservation_time) / 60) < $4::numeric
         AND (EXTRACT(EPOCH FROM reservation_time) / 60 + duration_minutes) > $5::numeric
         AND id <> COALESCE($6::text, '')
       ORDER BY reservation_time
       LIMIT 1`,
      [
        userId,
        input.tableId,
        input.date,
        endMinutes,
        startMinutes,
        excludeId ?? null,
      ],
    );
    return rows[0] ? mapRowToReservation(rows[0]) : undefined;
  }

  async create(
    userId: string,
    input: ReservationInput,
    table: { number: number; zone: string },
    actor: { userId: string; name: string | null },
  ): Promise<Reservation> {
    return withTransaction(async (sql) => {
      await sql`SELECT pg_advisory_xact_lock(hashtext(${reservationLockKey(userId, input)}))`;

      if (blocksTable(input.status)) {
        const conflict = await this.findConflict(userId, input, undefined, sql);
        if (conflict) throw new ReservationOverlapError(conflict);
      }

      const id = buildReservationId();
      const rows = await sql.query<ReservationRow>(
        `INSERT INTO reservations (
           id, user_id, customer_name, customer_phone, party_size,
           reservation_date, reservation_time, duration_minutes,
           table_id, table_number, zone, status, notes,
           created_by, created_by_name
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6::date, $7::time, $8,
           $9, $10, $11, $12, $13,
           $14, $15
         )
         RETURNING ${SELECT_FIELDS}`,
        [
          id,
          userId,
          input.customerName,
          input.customerPhone,
          input.partySize,
          input.date,
          input.time,
          Math.min(input.durationMinutes, MAX_RESERVATION_DURATION),
          input.tableId,
          table.number,
          table.zone,
          input.status,
          input.notes,
          actor.userId,
          actor.name,
        ],
      );
      return mapRowToReservation(rows[0]);
    });
  }

  async update(
    userId: string,
    id: string,
    input: ReservationInput,
    table: { number: number; zone: string },
    actor: { userId: string; name: string | null },
  ): Promise<Reservation | undefined> {
    return withTransaction(async (sql) => {
      await sql`SELECT pg_advisory_xact_lock(hashtext(${reservationLockKey(userId, input)}))`;

      const existingRows = await sql.query<ReservationRow>(
        `SELECT ${SELECT_FIELDS}
         FROM reservations
         WHERE user_id = $1 AND id = $2
         FOR UPDATE`,
        [userId, id],
      );
      if (!existingRows[0]) return undefined;

      if (blocksTable(input.status)) {
        const conflict = await this.findConflict(userId, input, id, sql);
        if (conflict) throw new ReservationOverlapError(conflict);
      }

      const rows = await sql.query<ReservationRow>(
        `UPDATE reservations
         SET customer_name = $3,
             customer_phone = $4,
             party_size = $5,
             reservation_date = $6::date,
             reservation_time = $7::time,
             duration_minutes = $8,
             table_id = $9,
             table_number = $10,
             zone = $11,
             status = $12,
             notes = $13,
             updated_by = $14,
             updated_by_name = $15,
             updated_at = NOW()
         WHERE user_id = $1 AND id = $2
         RETURNING ${SELECT_FIELDS}`,
        [
          userId,
          id,
          input.customerName,
          input.customerPhone,
          input.partySize,
          input.date,
          input.time,
          Math.min(input.durationMinutes, MAX_RESERVATION_DURATION),
          input.tableId,
          table.number,
          table.zone,
          input.status,
          input.notes,
          actor.userId,
          actor.name,
        ],
      );
      return rows[0] ? mapRowToReservation(rows[0]) : undefined;
    });
  }

  async remove(userId: string, id: string): Promise<boolean> {
    const sql = getSql();
    const rows = await sql.query<{ id: string }>(
      `DELETE FROM reservations
       WHERE user_id = $1 AND id = $2
       RETURNING id`,
      [userId, id],
    );
    return rows.length > 0;
  }
}

export const reservationStore = new ReservationStore();
