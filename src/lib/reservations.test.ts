import { describe, expect, it } from 'vitest';
import type { Reservation } from '@/types/reservation';
import {
  DEFAULT_RESERVATION_DURATION,
  findOverlappingReservation,
  isValidDateKey,
  mergeReservationInput,
  minutesToTime,
  normalizeTimeKey,
  parseReservationInput,
  parseReservationUpdate,
  reservationsOverlap,
  timeToMinutes,
} from './reservations';

function reservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: 'RES-1',
    customerName: 'Ana',
    customerPhone: null,
    partySize: 4,
    date: '2026-12-10',
    time: '20:00',
    durationMinutes: 90,
    tableId: 'TBL-1',
    tableNumber: 1,
    zone: 'salon',
    notes: null,
    status: 'confirmed',
    createdBy: null,
    createdByName: null,
    updatedBy: null,
    updatedByName: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

const validInput = {
  customerName: 'Ana Pérez',
  customerPhone: '11 5555 5555',
  partySize: 4,
  date: '2026-12-10',
  time: '20:30',
  durationMinutes: 90,
  tableId: 'TBL-1',
  notes: 'Junto a la ventana',
  status: 'confirmed',
};

describe('fechas y horas', () => {
  it('valida fechas de calendario reales', () => {
    expect(isValidDateKey('2026-12-10')).toBe(true);
    expect(isValidDateKey('2028-02-29')).toBe(true);
    expect(isValidDateKey('2026-02-31')).toBe(false);
    expect(isValidDateKey('2026-13-01')).toBe(false);
    expect(isValidDateKey('10/12/2026')).toBe(false);
  });

  it('normaliza y convierte horas', () => {
    expect(normalizeTimeKey('9:05')).toBe('09:05');
    expect(normalizeTimeKey('20:30')).toBe('20:30');
    expect(normalizeTimeKey('24:00')).toBeNull();
    expect(normalizeTimeKey('20:60')).toBeNull();
    expect(timeToMinutes('09:30')).toBe(570);
    expect(minutesToTime(570)).toBe('09:30');
    expect(minutesToTime(1440)).toBe('00:00');
  });
});

describe('reservationsOverlap', () => {
  it('detecta intervalos que se pisan', () => {
    expect(reservationsOverlap(1200, 90, 1230, 90)).toBe(true);
    expect(reservationsOverlap(1230, 90, 1200, 90)).toBe(true);
    expect(reservationsOverlap(1200, 90, 1200, 30)).toBe(true);
  });

  it('permite reservas contiguas o separadas', () => {
    expect(reservationsOverlap(1200, 90, 1290, 90)).toBe(false);
    expect(reservationsOverlap(1290, 90, 1200, 90)).toBe(false);
    expect(reservationsOverlap(1200, 90, 1400, 90)).toBe(false);
  });
});

describe('findOverlappingReservation', () => {
  const candidate = {
    date: '2026-12-10',
    time: '20:30',
    durationMinutes: 90,
    tableId: 'TBL-1',
    status: 'confirmed' as const,
  };

  it('encuentra el choque en la misma mesa y fecha', () => {
    const existing = reservation();
    expect(findOverlappingReservation(candidate, [existing])?.id).toBe('RES-1');
  });

  it('ignora otras mesas, otras fechas y estados que liberan la mesa', () => {
    expect(
      findOverlappingReservation(candidate, [reservation({ tableId: 'TBL-2' })]),
    ).toBeNull();
    expect(
      findOverlappingReservation(candidate, [reservation({ date: '2026-12-11' })]),
    ).toBeNull();
    expect(
      findOverlappingReservation(candidate, [reservation({ status: 'canceled' })]),
    ).toBeNull();
    expect(
      findOverlappingReservation(candidate, [reservation({ status: 'no_show' })]),
    ).toBeNull();
  });

  it('excluye la reserva que se está editando', () => {
    expect(findOverlappingReservation(candidate, [reservation()], 'RES-1')).toBeNull();
  });

  it('no bloquea si la reserva nueva está cancelada', () => {
    expect(
      findOverlappingReservation({ ...candidate, status: 'canceled' }, [reservation()]),
    ).toBeNull();
  });
});

describe('parseReservationInput', () => {
  it('acepta una reserva completa y normaliza opcionales', () => {
    expect(parseReservationInput(validInput)).toEqual({
      ok: true,
      value: validInput,
    });
    expect(
      parseReservationInput({
        ...validInput,
        customerPhone: '',
        notes: '',
        durationMinutes: undefined,
        status: undefined,
      }),
    ).toEqual({
      ok: true,
      value: {
        ...validInput,
        customerPhone: null,
        notes: null,
        durationMinutes: DEFAULT_RESERVATION_DURATION,
        status: 'confirmed',
      },
    });
  });

  it('rechaza datos faltantes o inválidos', () => {
    expect(parseReservationInput(null).ok).toBe(false);
    expect(parseReservationInput({ ...validInput, customerName: ' ' }).ok).toBe(false);
    expect(parseReservationInput({ ...validInput, partySize: 0 }).ok).toBe(false);
    expect(parseReservationInput({ ...validInput, partySize: 2.5 }).ok).toBe(false);
    expect(parseReservationInput({ ...validInput, date: '2026-02-30' }).ok).toBe(false);
    expect(parseReservationInput({ ...validInput, time: '25:00' }).ok).toBe(false);
    expect(parseReservationInput({ ...validInput, durationMinutes: 5 }).ok).toBe(false);
    expect(parseReservationInput({ ...validInput, tableId: '' }).ok).toBe(false);
    expect(parseReservationInput({ ...validInput, status: 'pending' }).ok).toBe(false);
  });
});

describe('parseReservationUpdate', () => {
  it('acepta un cambio parcial de estado', () => {
    expect(parseReservationUpdate({ status: 'seated' })).toEqual({
      ok: true,
      value: { status: 'seated' },
    });
  });

  it('permite limpiar teléfono y notas', () => {
    expect(parseReservationUpdate({ customerPhone: '', notes: null })).toEqual({
      ok: true,
      value: { customerPhone: null, notes: null },
    });
  });

  it('rechaza patches vacíos o con valores inválidos', () => {
    expect(parseReservationUpdate({})).toEqual({
      ok: false,
      error: 'Nada para actualizar',
    });
    expect(parseReservationUpdate({ status: 'pending' }).ok).toBe(false);
    expect(parseReservationUpdate({ partySize: 0 }).ok).toBe(false);
  });
});

describe('mergeReservationInput', () => {
  it('sólo pisa los campos del patch', () => {
    const base = parseReservationInput(validInput);
    if (!base.ok) throw new Error(base.error);
    expect(mergeReservationInput(base.value, { status: 'seated' })).toEqual({
      ...base.value,
      status: 'seated',
    });
  });
});
