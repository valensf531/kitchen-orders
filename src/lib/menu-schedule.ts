/* Disponibilidad horaria de un producto. Se guarda como JSONB en
   menu_items.schedule: días (0=domingo … 6=sábado) y una ventana HH:MM.
   null = disponible siempre. */

export interface MenuSchedule {
  days: number[];
  from: string | null;
  to: string | null;
}

const DAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function normalizeDays(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value >= 0 && value <= 6),
    ),
  ).sort((a, b) => a - b);
}

function normalizeTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return TIME_PATTERN.test(trimmed) ? trimmed : null;
}

export function parseMenuSchedule(raw: unknown): MenuSchedule | null {
  if (raw === null || raw === undefined) return null;
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const days = normalizeDays(record.days);
  let from = normalizeTime(record.from);
  let to = normalizeTime(record.to);
  if (!from || !to || from === to) {
    from = null;
    to = null;
  }
  if (days.length === 0 && !from && !to) return null;
  return { days, from, to };
}

export function validateMenuSchedule(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return 'Horario inválido';
  const record = raw as Record<string, unknown>;
  if (record.days !== undefined) {
    if (!Array.isArray(record.days)) return 'Días inválidos';
    if (
      record.days.some(
        (day) => !Number.isInteger(Number(day)) || Number(day) < 0 || Number(day) > 6,
      )
    ) {
      return 'Días inválidos';
    }
  }
  const from = record.from === undefined || record.from === null ? null : record.from;
  const to = record.to === undefined || record.to === null ? null : record.to;
  if (from !== null && (typeof from !== 'string' || !TIME_PATTERN.test(from))) {
    return 'Hora desde inválida';
  }
  if (to !== null && (typeof to !== 'string' || !TIME_PATTERN.test(to))) {
    return 'Hora hasta inválida';
  }
  if ((from === null) !== (to === null)) {
    return 'Completá la hora desde y hasta';
  }
  if (from !== null && from === to) {
    return 'La hora desde y hasta no pueden ser iguales';
  }
  return null;
}

function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function restaurantClock(now: Date, timeZone: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const weekday = parts.find((part) => part.type === 'weekday')?.value ?? 'Sun';
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? '0');
  return {
    day: WEEKDAY_INDEX[weekday] ?? 0,
    minutes: hour * 60 + minute,
  };
}

export function isWithinSchedule(
  schedule: MenuSchedule | null | undefined,
  now: Date,
  timeZone: string,
): boolean {
  if (!schedule) return true;
  const { day, minutes } = restaurantClock(now, timeZone);
  const dayMatches = (value: number) =>
    schedule.days.length === 0 || schedule.days.includes(value);

  if (!schedule.from || !schedule.to) return dayMatches(day);

  const from = timeToMinutes(schedule.from);
  const to = timeToMinutes(schedule.to);

  if (from <= to) {
    return dayMatches(day) && minutes >= from && minutes < to;
  }

  /* Ventana que cruza medianoche: la madrugada pertenece al día anterior. */
  if (minutes >= from) return dayMatches(day);
  if (minutes < to) return dayMatches((day + 6) % 7);
  return false;
}

export function scheduleLabel(schedule: MenuSchedule | null | undefined): string {
  if (!schedule) return 'Siempre disponible';
  const days =
    schedule.days.length === 0 || schedule.days.length === 7
      ? 'Todos los días'
      : schedule.days.map((day) => DAY_LABELS[day]).join(', ');
  if (!schedule.from || !schedule.to) return days;
  return `${days} · ${schedule.from}–${schedule.to}`;
}
