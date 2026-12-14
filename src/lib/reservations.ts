import {
  RESERVATION_STATUSES,
  blocksTable,
  type Reservation,
  type ReservationInput,
  type ReservationStatus,
  type ReservationUpdate,
} from '@/types/reservation';

export const DEFAULT_RESERVATION_DURATION = 90;
export const MIN_RESERVATION_DURATION = 15;
export const MAX_RESERVATION_DURATION = 480;
export const MAX_PARTY_SIZE = 50;
export const MAX_RESERVATION_DAYS = 62;

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_KEY_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function isReservationStatus(value: unknown): value is ReservationStatus {
  return (
    typeof value === 'string' &&
    (RESERVATION_STATUSES as readonly string[]).includes(value)
  );
}

/* Fecha de calendario real (rechaza 2026-02-31). */
export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_KEY_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function normalizeTimeKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = TIME_KEY_RE.exec(value.trim());
  if (!match) return null;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

export function timeToMinutes(value: string): number | null {
  const normalized = normalizeTimeKey(value);
  if (!normalized) return null;
  const [hours, minutes] = normalized.split(':').map(Number);
  return hours * 60 + minutes;
}

export function minutesToTime(value: number): string {
  const total = ((Math.round(value) % 1440) + 1440) % 1440;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/* Dos reservas se pisan si una empieza antes de que termine la otra. */
export function reservationsOverlap(
  startMinutes: number,
  durationMinutes: number,
  otherStartMinutes: number,
  otherDurationMinutes: number,
): boolean {
  const end = startMinutes + durationMinutes;
  const otherEnd = otherStartMinutes + otherDurationMinutes;
  return startMinutes < otherEnd && otherStartMinutes < end;
}

/* ¿La reserva nueva/actualizada choca con alguna existente de la misma mesa? */
export function findOverlappingReservation(
  candidate: Pick<Reservation, 'date' | 'time' | 'durationMinutes' | 'tableId' | 'status'>,
  existing: Reservation[],
  excludeId?: string,
): Reservation | null {
  if (!blocksTable(candidate.status)) return null;
  const start = timeToMinutes(candidate.time);
  if (start === null) return null;
  for (const reservation of existing) {
    if (reservation.id === excludeId) continue;
    if (reservation.tableId !== candidate.tableId) continue;
    if (reservation.date !== candidate.date) continue;
    if (!blocksTable(reservation.status)) continue;
    const otherStart = timeToMinutes(reservation.time);
    if (otherStart === null) continue;
    if (
      reservationsOverlap(
        start,
        candidate.durationMinutes,
        otherStart,
        reservation.durationMinutes,
      )
    ) {
      return reservation;
    }
  }
  return null;
}

export type ReservationParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parsePartySize(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_PARTY_SIZE) {
    return null;
  }
  return parsed;
}

function parseDuration(value: unknown): number | null {
  if (value === undefined || value === null || value === '') {
    return DEFAULT_RESERVATION_DURATION;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_RESERVATION_DURATION ||
    parsed > MAX_RESERVATION_DURATION
  ) {
    return null;
  }
  return parsed;
}

export function parseReservationInput(
  raw: unknown,
): ReservationParseResult<ReservationInput> {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Datos inválidos' };
  }
  const body = raw as Record<string, unknown>;

  const customerName = readText(body.customerName);
  if (!customerName) {
    return { ok: false, error: 'El nombre del cliente es obligatorio' };
  }
  if (customerName.length > 100) {
    return { ok: false, error: 'El nombre no puede superar los 100 caracteres' };
  }

  const customerPhone = readText(body.customerPhone);
  if (customerPhone.length > 30) {
    return { ok: false, error: 'El teléfono no puede superar los 30 caracteres' };
  }

  const partySize = parsePartySize(body.partySize);
  if (partySize === null) {
    return {
      ok: false,
      error: `La cantidad de personas debe ser un entero entre 1 y ${MAX_PARTY_SIZE}`,
    };
  }

  if (!isValidDateKey(body.date)) {
    return { ok: false, error: 'La fecha de la reserva no es válida' };
  }
  const time = normalizeTimeKey(body.time);
  if (!time) {
    return { ok: false, error: 'La hora de la reserva no es válida' };
  }

  const durationMinutes = parseDuration(body.durationMinutes);
  if (durationMinutes === null) {
    return {
      ok: false,
      error: `La duración debe estar entre ${MIN_RESERVATION_DURATION} y ${MAX_RESERVATION_DURATION} minutos`,
    };
  }

  const tableId = readText(body.tableId);
  if (!tableId) {
    return { ok: false, error: 'Elegí una mesa para la reserva' };
  }
  if (tableId.length > 50) {
    return { ok: false, error: 'Mesa inválida' };
  }

  const notes = readText(body.notes);
  if (notes.length > 500) {
    return { ok: false, error: 'Las notas no pueden superar los 500 caracteres' };
  }

  let status: ReservationStatus = 'confirmed';
  if (body.status !== undefined) {
    if (!isReservationStatus(body.status)) {
      return { ok: false, error: 'Estado de reserva inválido' };
    }
    status = body.status;
  }

  return {
    ok: true,
    value: {
      customerName,
      customerPhone: customerPhone || null,
      partySize,
      date: body.date,
      time,
      durationMinutes,
      tableId,
      notes: notes || null,
      status,
    },
  };
}

/* PATCH parcial: sólo se aceptan los campos presentes. */
export function parseReservationUpdate(
  raw: unknown,
): ReservationParseResult<ReservationUpdate> {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Datos inválidos' };
  }
  const body = raw as Record<string, unknown>;
  const patch: ReservationUpdate = {};

  if (body.customerName !== undefined) {
    const customerName = readText(body.customerName);
    if (!customerName) {
      return { ok: false, error: 'El nombre del cliente es obligatorio' };
    }
    if (customerName.length > 100) {
      return { ok: false, error: 'El nombre no puede superar los 100 caracteres' };
    }
    patch.customerName = customerName;
  }

  if (body.customerPhone !== undefined) {
    const customerPhone = readText(body.customerPhone);
    if (customerPhone.length > 30) {
      return { ok: false, error: 'El teléfono no puede superar los 30 caracteres' };
    }
    patch.customerPhone = customerPhone || null;
  }

  if (body.partySize !== undefined) {
    const partySize = parsePartySize(body.partySize);
    if (partySize === null) {
      return {
        ok: false,
        error: `La cantidad de personas debe ser un entero entre 1 y ${MAX_PARTY_SIZE}`,
      };
    }
    patch.partySize = partySize;
  }

  if (body.date !== undefined) {
    if (!isValidDateKey(body.date)) {
      return { ok: false, error: 'La fecha de la reserva no es válida' };
    }
    patch.date = body.date;
  }

  if (body.time !== undefined) {
    const time = normalizeTimeKey(body.time);
    if (!time) {
      return { ok: false, error: 'La hora de la reserva no es válida' };
    }
    patch.time = time;
  }

  if (body.durationMinutes !== undefined) {
    const durationMinutes = parseDuration(body.durationMinutes);
    if (durationMinutes === null) {
      return {
        ok: false,
        error: `La duración debe estar entre ${MIN_RESERVATION_DURATION} y ${MAX_RESERVATION_DURATION} minutos`,
      };
    }
    patch.durationMinutes = durationMinutes;
  }

  if (body.tableId !== undefined) {
    const tableId = readText(body.tableId);
    if (!tableId) {
      return { ok: false, error: 'Elegí una mesa para la reserva' };
    }
    patch.tableId = tableId;
  }

  if (body.notes !== undefined) {
    const notes = readText(body.notes);
    if (notes.length > 500) {
      return { ok: false, error: 'Las notas no pueden superar los 500 caracteres' };
    }
    patch.notes = notes || null;
  }

  if (body.status !== undefined) {
    if (!isReservationStatus(body.status)) {
      return { ok: false, error: 'Estado de reserva inválido' };
    }
    patch.status = body.status;
  }

  if (Object.keys(patch).length === 0) {
    return { ok: false, error: 'Nada para actualizar' };
  }
  return { ok: true, value: patch };
}

export function mergeReservationInput(
  base: ReservationInput,
  patch: ReservationUpdate,
): ReservationInput {
  return { ...base, ...patch };
}
