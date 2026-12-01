import { describe, expect, it } from 'vitest';
import {
  isWithinSchedule,
  parseMenuSchedule,
  scheduleLabel,
  validateMenuSchedule,
} from '@/lib/menu-schedule';

const TZ = 'America/Argentina/Buenos_Aires';

describe('parseMenuSchedule', () => {
  it('normaliza días y ventanas', () => {
    expect(parseMenuSchedule(null)).toBeNull();
    expect(parseMenuSchedule({ days: [], from: null, to: null })).toBeNull();
    expect(parseMenuSchedule({ days: [3, 1, 3], from: '08:00', to: '12:00' })).toEqual({
      days: [1, 3],
      from: '08:00',
      to: '12:00',
    });
    expect(parseMenuSchedule({ days: [1], from: '08:00', to: '' })).toEqual({
      days: [1],
      from: null,
      to: null,
    });
  });

  it('acepta un string JSON', () => {
    expect(parseMenuSchedule('{"days":[1],"from":"09:00","to":"10:00"}')).toEqual({
      days: [1],
      from: '09:00',
      to: '10:00',
    });
  });
});

describe('validateMenuSchedule', () => {
  it('acepta null y objetos válidos', () => {
    expect(validateMenuSchedule(null)).toBeNull();
    expect(validateMenuSchedule({ days: [1, 2], from: '08:00', to: '12:00' })).toBeNull();
  });

  it('rechaza días, horas y rangos inválidos', () => {
    expect(validateMenuSchedule({ days: [7] })).toBe('Días inválidos');
    expect(validateMenuSchedule({ from: '25:00', to: '12:00' })).toBe('Hora desde inválida');
    expect(validateMenuSchedule({ from: '08:00' })).toBe('Completá la hora desde y hasta');
    expect(validateMenuSchedule({ from: '08:00', to: '08:00' })).toBe(
      'La hora desde y hasta no pueden ser iguales',
    );
  });
});

describe('isWithinSchedule', () => {
  it('sin horario está siempre disponible', () => {
    expect(isWithinSchedule(null, new Date('2026-11-09T13:30:00Z'), TZ)).toBe(true);
  });

  it('valida días de la semana en la zona del restaurante', () => {
    const onlyMonday = parseMenuSchedule({ days: [1] });
    // Lunes 9/11/2026 10:30 en Buenos Aires.
    expect(isWithinSchedule(onlyMonday, new Date('2026-11-09T13:30:00Z'), TZ)).toBe(true);
    // Martes 10/11/2026 10:30 en Buenos Aires.
    expect(isWithinSchedule(onlyMonday, new Date('2026-11-10T13:30:00Z'), TZ)).toBe(false);
  });

  it('valida la ventana horaria (fin exclusivo)', () => {
    const morning = parseMenuSchedule({ from: '08:00', to: '12:00' });
    expect(isWithinSchedule(morning, new Date('2026-11-09T11:00:00Z'), TZ)).toBe(true); // 08:00
    expect(isWithinSchedule(morning, new Date('2026-11-09T13:30:00Z'), TZ)).toBe(true); // 10:30
    expect(isWithinSchedule(morning, new Date('2026-11-09T15:00:00Z'), TZ)).toBe(false); // 12:00
    expect(isWithinSchedule(morning, new Date('2026-11-09T10:59:00Z'), TZ)).toBe(false); // 07:59
  });

  it('maneja ventanas que cruzan medianoche', () => {
    const overnight = parseMenuSchedule({ days: [5], from: '22:00', to: '02:00' });
    // Viernes 13/11/2026 23:30 en Buenos Aires.
    expect(isWithinSchedule(overnight, new Date('2026-11-14T02:30:00Z'), TZ)).toBe(true);
    // Sábado 14/11/2026 01:30: sigue siendo la ventana del viernes.
    expect(isWithinSchedule(overnight, new Date('2026-11-14T04:30:00Z'), TZ)).toBe(true);
    // Sábado 14/11/2026 03:00: ya cerró.
    expect(isWithinSchedule(overnight, new Date('2026-11-14T06:00:00Z'), TZ)).toBe(false);
  });
});

describe('scheduleLabel', () => {
  it('describe días y horarios', () => {
    expect(scheduleLabel(null)).toBe('Siempre disponible');
    expect(scheduleLabel(parseMenuSchedule({ days: [1, 2] }))).toBe('Lun, Mar');
    expect(scheduleLabel(parseMenuSchedule({ from: '08:00', to: '12:00' }))).toBe(
      'Todos los días · 08:00–12:00',
    );
  });
});
