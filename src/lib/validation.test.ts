import { describe, expect, it } from 'vitest';
import {
  parseTableCreateInput,
  parseTableUpdateInput,
  parseZoneName,
} from '@/lib/validation';

describe('parseTableCreateInput', () => {
  it('acepta una mesa válida mínima', () => {
    const result = parseTableCreateInput({ number: 5, zone: 'salon' });
    expect(result).toEqual({ ok: true, value: { number: 5, zone: 'salon' } });
  });

  it('acepta forma, asientos y posición', () => {
    const result = parseTableCreateInput({
      number: 12,
      zone: 'terraza',
      shape: 'rectangle',
      seats: 6,
      position: { x: 120, y: 80 },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.shape).toBe('rectangle');
      expect(result.value.seats).toBe(6);
      expect(result.value.position).toEqual({ x: 120, y: 80 });
    }
  });

  it('rechaza números inválidos', () => {
    for (const number of [0, -1, 1.5, 'abc', 10_001, null, undefined]) {
      const result = parseTableCreateInput({ number, zone: 'salon' });
      expect(result.ok).toBe(false);
    }
  });

  it('rechaza zona vacía o demasiado larga', () => {
    expect(parseTableCreateInput({ number: 1, zone: '' }).ok).toBe(false);
    expect(parseTableCreateInput({ number: 1, zone: 'x'.repeat(101) }).ok).toBe(false);
  });

  it('rechaza forma, asientos y posición inválidos', () => {
    expect(parseTableCreateInput({ number: 1, zone: 'salon', shape: 'oval' }).ok).toBe(false);
    expect(parseTableCreateInput({ number: 1, zone: 'salon', seats: 0 }).ok).toBe(false);
    expect(
      parseTableCreateInput({ number: 1, zone: 'salon', position: { x: -5, y: 10 } }).ok,
    ).toBe(false);
  });

  it('rechaza cuerpos que no son objetos', () => {
    expect(parseTableCreateInput(null).ok).toBe(false);
    expect(parseTableCreateInput('x').ok).toBe(false);
    expect(parseTableCreateInput([]).ok).toBe(false);
  });
});

describe('parseTableUpdateInput', () => {
  it('permite actualizaciones parciales válidas', () => {
    const result = parseTableUpdateInput({ seats: 8 });
    expect(result).toEqual({ ok: true, value: { seats: 8 } });
  });

  it('valida estados permitidos', () => {
    expect(parseTableUpdateInput({ status: 'occupied' }).ok).toBe(true);
    expect(parseTableUpdateInput({ status: 'vip' }).ok).toBe(false);
  });

  it('rechaza posiciones incompletas', () => {
    expect(parseTableUpdateInput({ position: { x: 10 } }).ok).toBe(false);
  });
});

describe('parseZoneName', () => {
  it('recorta y acepta nombres válidos', () => {
    expect(parseZoneName({ name: '  Terraza  ' })).toEqual({
      ok: true,
      value: 'Terraza',
    });
  });

  it('rechaza vacíos y demasiado largos', () => {
    expect(parseZoneName({ name: '   ' }).ok).toBe(false);
    expect(parseZoneName({ name: 'x'.repeat(101) }).ok).toBe(false);
    expect(parseZoneName(null).ok).toBe(false);
  });
});
