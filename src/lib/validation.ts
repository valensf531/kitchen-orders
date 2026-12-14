/* Validación de entrada compartida por las rutas de la API. Cada parser
   devuelve un resultado discriminado para responder 400 con un mensaje
   concreto, sin dejar que datos inválidos lleguen a PostgreSQL. */
import type { CreateTableInput, TablePosition } from '@/types/table';

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export const TABLE_SHAPES = ['circle', 'square', 'rectangle'] as const;
export const CATEGORY_KINDS = ['food', 'drink'] as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readTrimmedString(
  value: unknown,
  { min = 1, max = 100 }: { min?: number; max?: number } = {},
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) return null;
  return trimmed;
}

export function readInteger(
  value: unknown,
  { min, max }: { min: number; max: number },
): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

export function readFiniteNumber(
  value: unknown,
  { min, max }: { min: number; max: number },
): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

function readPosition(value: unknown): TablePosition | null {
  if (!isRecord(value)) return null;
  const x = readFiniteNumber(value.x, { min: 0, max: 5000 });
  const y = readFiniteNumber(value.y, { min: 0, max: 5000 });
  if (x === null || y === null) return null;
  return { x, y };
}

export function parseTableCreateInput(body: unknown): ParseResult<CreateTableInput> {
  if (!isRecord(body)) return { ok: false, error: 'Datos de mesa inválidos' };

  const number = readInteger(body.number, { min: 1, max: 10_000 });
  if (number === null) {
    return { ok: false, error: 'El número de mesa debe ser un entero entre 1 y 10000' };
  }

  const zone = readTrimmedString(body.zone, { min: 1, max: 100 });
  if (!zone) {
    return { ok: false, error: 'La zona es obligatoria' };
  }

  const shape = body.shape === undefined ? undefined : body.shape;
  if (
    shape !== undefined &&
    !TABLE_SHAPES.includes(shape as (typeof TABLE_SHAPES)[number])
  ) {
    return { ok: false, error: 'Forma de mesa inválida' };
  }

  const seats = body.seats === undefined ? undefined : readInteger(body.seats, { min: 1, max: 100 });
  if (body.seats !== undefined && seats === null) {
    return { ok: false, error: 'La cantidad de asientos debe ser un entero entre 1 y 100' };
  }

  const position = body.position === undefined ? undefined : readPosition(body.position);
  if (body.position !== undefined && position === null) {
    return { ok: false, error: 'La posición de la mesa es inválida' };
  }

  return {
    ok: true,
    value: {
      number,
      zone,
      ...(shape !== undefined ? { shape } : {}),
      ...(seats !== null && seats !== undefined ? { seats } : {}),
      ...(position ? { position } : {}),
    } as CreateTableInput,
  };
}

export function parseTableUpdateInput(body: unknown): ParseResult<Partial<CreateTableInput>> {
  if (!isRecord(body)) return { ok: false, error: 'Datos de mesa inválidos' };
  const value: Partial<CreateTableInput> = {};

  if (body.number !== undefined) {
    const number = readInteger(body.number, { min: 1, max: 10_000 });
    if (number === null) {
      return { ok: false, error: 'El número de mesa debe ser un entero entre 1 y 10000' };
    }
    value.number = number;
  }

  if (body.zone !== undefined) {
    const zone = readTrimmedString(body.zone, { min: 1, max: 100 });
    if (!zone) return { ok: false, error: 'La zona es inválida' };
    value.zone = zone as CreateTableInput['zone'];
  }

  if (body.shape !== undefined) {
    if (!TABLE_SHAPES.includes(body.shape as (typeof TABLE_SHAPES)[number])) {
      return { ok: false, error: 'Forma de mesa inválida' };
    }
    value.shape = body.shape as CreateTableInput['shape'];
  }

  if (body.seats !== undefined) {
    const seats = readInteger(body.seats, { min: 1, max: 100 });
    if (seats === null) {
      return { ok: false, error: 'La cantidad de asientos debe ser un entero entre 1 y 100' };
    }
    value.seats = seats;
  }

  if (body.position !== undefined) {
    const position = readPosition(body.position);
    if (!position) return { ok: false, error: 'La posición de la mesa es inválida' };
    value.position = position;
  }

  const status = body.status;
  if (
    status !== undefined &&
    !['available', 'occupied', 'pending_payment', 'paid'].includes(String(status))
  ) {
    return { ok: false, error: 'Estado de mesa inválido' };
  }

  return { ok: true, value };
}

export function parseZoneName(body: unknown): ParseResult<string> {
  if (!isRecord(body)) return { ok: false, error: 'Datos de zona inválidos' };
  const name = readTrimmedString(body.name, { min: 1, max: 100 });
  if (!name) return { ok: false, error: 'El nombre de la zona es obligatorio (máx. 100)' };
  return { ok: true, value: name };
}
