'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import type { Reservation, ReservationStatus } from '@/types/reservation';
import { RESERVATION_STATUS_CONFIG } from '@/types/reservation';
import type { Table, Zone } from '@/types/table';
import {
  DEFAULT_RESERVATION_DURATION,
  MAX_PARTY_SIZE,
  minutesToTime,
} from '@/lib/reservations';
import { ConfirmDialog } from './ConfirmDialog';
import { Dialog } from './Dialog';

const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

const DURATION_OPTIONS = [60, 90, 120, 150, 180, 240];

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function todayKey(): string {
  return toDateKey(new Date());
}

function startOfMonthKey(key: string): string {
  const date = parseDateKey(key);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-01`;
}

function addDaysKey(key: string, days: number): string {
  const date = parseDateKey(key);
  date.setDate(date.getDate() + days);
  return toDateKey(date);
}

/* Grilla fija de 6 semanas, arrancando el lunes. */
function monthGridKeys(monthKey: string): string[] {
  const first = parseDateKey(monthKey);
  const offset = (first.getDay() + 6) % 7;
  const start = parseDateKey(addDaysKey(monthKey, -offset));
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return toDateKey(date);
  });
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function monthLabel(key: string): string {
  return capitalize(
    new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(
      parseDateKey(key),
    ),
  );
}

function dayLabel(key: string): string {
  return capitalize(
    new Intl.DateTimeFormat('es-AR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(parseDateKey(key)),
  );
}

function defaultTimeFor(dateKey: string): string {
  const now = new Date();
  if (dateKey !== toDateKey(now)) return '20:00';
  const minutes = now.getHours() * 60 + now.getMinutes();
  const rounded = Math.ceil((minutes + 15) / 30) * 30;
  return minutesToTime(rounded);
}

function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/* Etiqueta relativa para el día elegido (Hoy, Mañana, Ayer). */
function relativeDayLabel(key: string): string | null {
  const today = todayKey();
  if (key === today) return 'Hoy';
  if (key === addDaysKey(today, 1)) return 'Mañana';
  if (key === addDaysKey(today, -1)) return 'Ayer';
  return null;
}

type StatusFilter = ReservationStatus | 'all';

interface FormState {
  customerName: string;
  customerPhone: string;
  partySize: string;
  date: string;
  time: string;
  durationMinutes: string;
  tableId: string;
  notes: string;
  status: ReservationStatus;
}

function emptyForm(dateKey: string): FormState {
  return {
    customerName: '',
    customerPhone: '',
    partySize: '2',
    date: dateKey,
    time: defaultTimeFor(dateKey),
    durationMinutes: String(DEFAULT_RESERVATION_DURATION),
    tableId: '',
    notes: '',
    status: 'confirmed',
  };
}

export function ReservationsPanel() {
  const [monthKey, setMonthKey] = useState(() => startOfMonthKey(todayKey()));
  const [selectedDate, setSelectedDate] = useState(() => todayKey());
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const [tables, setTables] = useState<Table[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [tablesError, setTablesError] = useState('');
  const [loadingTables, setLoadingTables] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Reservation | null>(null);
  const [form, setForm] = useState<FormState>(() => emptyForm(todayKey()));
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [deleting, setDeleting] = useState<Reservation | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const calendarRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const gridDays = useMemo(() => monthGridKeys(monthKey), [monthKey]);
  const rangeStart = gridDays[0];
  const rangeEnd = gridDays[gridDays.length - 1];

  const loadTables = useCallback(async () => {
    setLoadingTables(true);
    setTablesError('');
    try {
      const [tablesRes, zonesRes] = await Promise.all([
        fetch('/api/tables'),
        fetch('/api/zones'),
      ]);
      if (!tablesRes.ok || !zonesRes.ok) {
        setTablesError('No se pudieron cargar las mesas.');
        return;
      }
      const tablesData = await tablesRes.json();
      const zonesData = await zonesRes.json();
      setTables(tablesData.tables ?? []);
      setZones(zonesData.zones ?? []);
    } catch {
      setTablesError('Error de red al cargar las mesas.');
    } finally {
      setLoadingTables(false);
    }
  }, []);

  useEffect(() => {
    void loadTables();
  }, [loadTables]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    const params = new URLSearchParams({ from: rangeStart, to: rangeEnd });
    fetch(`/api/reservations?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          throw new Error(data?.error ?? 'No se pudieron cargar las reservas.');
        }
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        setReservations(Array.isArray(data.reservations) ? data.reservations : []);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(
          error instanceof Error ? error.message : 'No se pudieron cargar las reservas.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [rangeStart, rangeEnd, refreshKey]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const zoneName = useCallback(
    (slug: string) => zones.find((zone) => zone.slug === slug)?.name ?? slug,
    [zones],
  );

  const reservationsByDate = useMemo(() => {
    const map = new Map<string, Reservation[]>();
    for (const reservation of reservations) {
      const list = map.get(reservation.date);
      if (list) list.push(reservation);
      else map.set(reservation.date, [reservation]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.time.localeCompare(b.time));
    }
    return map;
  }, [reservations]);

  const dayReservations = useMemo(
    () => reservationsByDate.get(selectedDate) ?? [],
    [reservationsByDate, selectedDate],
  );
  const activeDayCount = dayReservations.filter(
    (reservation) => reservation.status === 'confirmed' || reservation.status === 'seated',
  ).length;

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: dayReservations.length,
      confirmed: 0,
      seated: 0,
      no_show: 0,
      canceled: 0,
    };
    for (const reservation of dayReservations) counts[reservation.status] += 1;
    return counts;
  }, [dayReservations]);

  const filteredDayReservations = useMemo(() => {
    const term = search.trim().toLowerCase();
    return dayReservations.filter((reservation) => {
      if (statusFilter !== 'all' && reservation.status !== statusFilter) return false;
      if (!term) return true;
      return (
        reservation.customerName.toLowerCase().includes(term) ||
        (reservation.customerPhone ?? '').toLowerCase().includes(term)
      );
    });
  }, [dayReservations, statusFilter, search]);

  const tableGroups = useMemo(() => {
    const groups = new Map<string, { slug: string; name: string; tables: Table[] }>();
    for (const table of tables) {
      const group = groups.get(table.zone);
      if (group) group.tables.push(table);
      else
        groups.set(table.zone, {
          slug: table.zone,
          name: zoneName(table.zone),
          tables: [table],
        });
    }
    return Array.from(groups.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((group) => ({
        ...group,
        tables: [...group.tables].sort((a, b) => a.number - b.number),
      }));
  }, [tables, zoneName]);

  const today = todayKey();

  const openCreateFor = useCallback(
    (dateKey: string) => {
      if (loadingTables || tables.length === 0) return;
      setEditing(null);
      setForm(emptyForm(dateKey));
      setSelectedDate(dateKey);
      setMonthKey(startOfMonthKey(dateKey));
      setFormError('');
      setModalOpen(true);
    },
    [loadingTables, tables.length],
  );

  const openCreate = useCallback(() => {
    openCreateFor(selectedDate);
  }, [openCreateFor, selectedDate]);

  const openEdit = (reservation: Reservation) => {
    setEditing(reservation);
    setForm({
      customerName: reservation.customerName,
      customerPhone: reservation.customerPhone ?? '',
      partySize: String(reservation.partySize),
      date: reservation.date,
      time: reservation.time,
      durationMinutes: String(reservation.durationMinutes),
      tableId: reservation.tableId,
      notes: reservation.notes ?? '',
      status: reservation.status,
    });
    setFormError('');
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setFormError('');
  };

  const handleSelectDay = useCallback((day: string) => {
    setSelectedDate(day);
    setMonthKey((current) =>
      day.slice(0, 7) !== current.slice(0, 7) ? startOfMonthKey(day) : current,
    );
  }, []);

  const goToToday = useCallback(() => {
    const now = todayKey();
    setSelectedDate(now);
    setMonthKey(startOfMonthKey(now));
  }, []);

  const shiftMonth = (delta: number) => {
    const date = parseDateKey(monthKey);
    const next = new Date(date.getFullYear(), date.getMonth() + delta, 1);
    const nextKey = toDateKey(next);
    setMonthKey(nextKey);
    setSelectedDate(nextKey);
  };

  /* Foco del calendario: roving tabindex + flechas para moverse como grilla. */
  const focusDayButton = useCallback((key: string) => {
    requestAnimationFrame(() => {
      calendarRef.current
        ?.querySelector<HTMLButtonElement>(`[data-day="${key}"]`)
        ?.focus();
    });
  }, []);

  const moveCalendarSelection = useCallback(
    (days: number, months = 0) => {
      const base = parseDateKey(selectedDate);
      if (months !== 0) base.setMonth(base.getMonth() + months);
      const next = months !== 0 ? toDateKey(base) : addDaysKey(selectedDate, days);
      handleSelectDay(next);
      focusDayButton(next);
    },
    [selectedDate, focusDayButton, handleSelectDay],
  );

  const handleCalendarKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const offsets: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [-7, 0],
      ArrowDown: [7, 0],
      PageUp: [0, -1],
      PageDown: [0, 1],
    };
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const weekday = (parseDateKey(selectedDate).getDay() + 6) % 7;
      moveCalendarSelection(event.key === 'Home' ? -weekday : 6 - weekday);
      return;
    }
    if (event.key.toLowerCase() === 't') {
      event.preventDefault();
      const today = todayKey();
      setSelectedDate(today);
      setMonthKey(startOfMonthKey(today));
      focusDayButton(today);
      return;
    }
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    moveCalendarSelection(offset[0], offset[1]);
  };

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      shiftMonth(dx > 0 ? -1 : 1);
    }
  };

  /* Atajos de teclado: N crea una reserva; T vuelve a hoy. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (modalOpen || deleting) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key.toLowerCase() === 'n') {
        event.preventDefault();
        openCreate();
      } else if (event.key.toLowerCase() === 't') {
        event.preventDefault();
        goToToday();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, deleting, openCreate, goToToday]);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setFormError('');
    setActionError('');

    if (!form.customerName.trim()) {
      setFormError('El nombre del cliente es obligatorio.');
      return;
    }
    if (!form.tableId) {
      setFormError('Elegí una mesa para la reserva.');
      return;
    }
    if (!form.date) {
      setFormError('Elegí la fecha de la reserva.');
      return;
    }
    if (!form.time) {
      setFormError('Elegí la hora de la reserva.');
      return;
    }
    const partySize = Number(form.partySize);
    if (!Number.isInteger(partySize) || partySize < 1 || partySize > MAX_PARTY_SIZE) {
      setFormError(`La cantidad de personas debe ser entre 1 y ${MAX_PARTY_SIZE}.`);
      return;
    }

    const payload = {
      customerName: form.customerName.trim(),
      customerPhone: form.customerPhone.trim(),
      partySize,
      date: form.date,
      time: form.time,
      durationMinutes: Number(form.durationMinutes),
      tableId: form.tableId,
      notes: form.notes.trim(),
      status: form.status,
    };

    setSaving(true);
    try {
      const res = await fetch(
        editing ? `/api/reservations/${editing.id}` : '/api/reservations',
        {
          method: editing ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(data?.error ?? 'No se pudo guardar la reserva.');
        return;
      }
      const saved = data.reservation as Reservation;
      setReservations((previous) =>
        editing
          ? previous.map((item) => (item.id === saved.id ? saved : item))
          : [...previous, saved],
      );
      setSelectedDate(saved.date);
      setMonthKey(startOfMonthKey(saved.date));
      setModalOpen(false);
      setNotice(editing ? 'Reserva actualizada.' : 'Reserva creada.');
      setRefreshKey((key) => key + 1);
    } catch {
      setFormError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (reservation: Reservation, status: ReservationStatus) => {
    setActionId(reservation.id);
    setActionError('');
    try {
      const res = await fetch(`/api/reservations/${reservation.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(data?.error ?? 'No se pudo actualizar la reserva.');
        return;
      }
      const saved = data.reservation as Reservation;
      setReservations((previous) =>
        previous.map((item) => (item.id === saved.id ? saved : item)),
      );
      const labels: Record<ReservationStatus, string> = {
        confirmed: 'Reserva reabierta.',
        seated: 'Llegada registrada.',
        no_show: 'Reserva marcada como no asistió.',
        canceled: 'Reserva cancelada.',
      };
      setNotice(labels[status]);
    } catch {
      setActionError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setActionId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    setActionError('');
    try {
      const res = await fetch(`/api/reservations/${deleting.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setActionError(data?.error ?? 'No se pudo eliminar la reserva.');
        return;
      }
      setReservations((previous) =>
        previous.filter((item) => item.id !== deleting.id),
      );
      setDeleting(null);
      setNotice('Reserva eliminada.');
    } catch {
      setActionError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const durationChoices = DURATION_OPTIONS.includes(Number(form.durationMinutes))
    ? DURATION_OPTIONS
    : [...DURATION_OPTIONS, Number(form.durationMinutes)].sort((a, b) => a - b);

  return (
    <div className="p-4 sm:p-6">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-bold leading-tight text-ink">Reservas</h1>
              <p className="text-xs text-ink-muted">
                Calendario de mesas, llegadas y no-shows.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openCreate}
            disabled={loadingTables || tables.length === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-action px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-action disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Nueva reserva
          </button>
        </div>

        {tablesError && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <p className="flex-1">{tablesError}</p>
            <button
              type="button"
              onClick={() => void loadTables()}
              className="rounded-lg p-1 hover:bg-amber-100"
              aria-label="Reintentar"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        )}
        {!tablesError && !loadingTables && tables.length === 0 && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <p className="flex-1">
              Todavía no hay mesas. Creálas en Configuración → Local para poder reservar.
            </p>
          </div>
        )}

        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
          >
            <Check className="h-4 w-4 shrink-0" />
            <p className="flex-1">{notice}</p>
          </div>
        )}
        {actionError && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <p className="flex-1">{actionError}</p>
            <button
              type="button"
              onClick={() => setActionError('')}
              className="rounded-lg p-1 hover:bg-rose-100"
              aria-label="Cerrar aviso"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)] lg:items-start">
          <section className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft p-4">
              <h2 className="text-base font-bold text-ink">{monthLabel(monthKey)}</h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Mes anterior"
                  className="rounded-lg border border-line p-2 text-ink-muted transition-colors hover:bg-canvas-deep hover:text-ink"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={goToToday}
                  className="rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink-soft transition-colors hover:bg-canvas-deep hover:text-ink"
                >
                  Hoy
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="Mes siguiente"
                  className="rounded-lg border border-line p-2 text-ink-muted transition-colors hover:bg-canvas-deep hover:text-ink"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="p-3 sm:p-4 select-none" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
              <div
                ref={calendarRef}
                role="group"
                aria-label="Calendario de reservas. Usá las flechas para moverte entre días."
                className="grid grid-cols-7 gap-1"
                onKeyDown={handleCalendarKeyDown}
              >
                {WEEKDAY_LABELS.map((label) => (
                  <div
                    key={label}
                    className="pb-1 text-center text-[10px] font-bold uppercase tracking-wide text-ink-muted"
                  >
                    {label}
                  </div>
                ))}
                {gridDays.map((day) => {
                  const inMonth = day.slice(0, 7) === monthKey.slice(0, 7);
                  const isSelected = day === selectedDate;
                  const isToday = day === today;
                  const dayList = reservationsByDate.get(day) ?? [];
                  const activeCount = dayList.filter(
                    (reservation) =>
                      reservation.status === 'confirmed' || reservation.status === 'seated',
                  ).length;
                  return (
                    <button
                      key={day}
                      type="button"
                      data-day={day}
                      onClick={() => handleSelectDay(day)}
                      onDoubleClick={() => openCreateFor(day)}
                      tabIndex={isSelected ? 0 : -1}
                      aria-pressed={isSelected}
                      aria-current={isToday ? 'date' : undefined}
                      aria-label={`${dayLabel(day)}${activeCount > 0 ? `, ${activeCount} reserva(s)` : ''}`}
                      title={`Doble clic para reservar el ${dayLabel(day)}`}
                      className={`relative flex h-11 flex-col items-center justify-center rounded-xl border text-sm touch-manipulation transition-all active:scale-95 sm:h-12 ${
                        isSelected
                          ? 'border-ink bg-action font-bold text-white'
                          : isToday
                            ? 'border-teal-400 bg-teal-100 font-bold text-teal-800 hover:border-teal-500'
                            : inMonth
                              ? 'border-line bg-surface text-ink-soft hover:bg-canvas-deep'
                              : 'border-transparent bg-transparent text-ink-muted hover:bg-canvas-deep'
                      }`}
                    >
                      {Number(day.slice(8, 10))}
                      {activeCount > 0 && (
                        <span
                          className={`mt-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none ${
                            isSelected
                              ? 'bg-surface/20 text-white'
                              : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {activeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line-soft pt-3 text-[11px] text-ink-muted">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  {RESERVATION_STATUS_CONFIG.confirmed.label}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-indigo-500" />
                  {RESERVATION_STATUS_CONFIG.seated.label}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                  {RESERVATION_STATUS_CONFIG.no_show.label}
                </span>
                <span className="ml-auto inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Duración por defecto: {durationLabel(DEFAULT_RESERVATION_DURATION)}
                </span>
                <span className="inline-flex items-center gap-1 text-ink-muted">
                  Doble clic: reservar · Flechas: días · N: nueva · T: hoy
                </span>
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className="flex items-center justify-between gap-2 border-b border-line-soft p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-base font-bold text-ink">
                    {dayLabel(selectedDate)}
                  </h2>
                  {relativeDayLabel(selectedDate) && (
                    <span className="rounded-full border border-brand/40 bg-brand-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-ink">
                      {relativeDayLabel(selectedDate)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-ink-muted">
                  {dayReservations.length === 0
                    ? 'Sin reservas'
                    : `${activeDayCount} activa(s) · ${dayReservations.length} en total`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {loading && <Loader2 className="h-4 w-4 animate-spin text-ink-muted" />}
                <button
                  type="button"
                  onClick={openCreate}
                  disabled={loadingTables || tables.length === 0}
                  aria-label="Nueva reserva para este día"
                  title="Nueva reserva para este día (N)"
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink-soft transition-colors hover:bg-canvas-deep disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Agregar</span>
                </button>
              </div>
            </div>

            <div className="space-y-2 border-b border-line-soft px-3 py-3 sm:px-4">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Buscar por nombre o teléfono…"
                  aria-label="Buscar reservas de este día"
                  autoComplete="off"
                  enterKeyHint="search"
                  className="w-full rounded-xl border border-line bg-surface py-2 pl-9 pr-9 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-muted transition-colors hover:bg-canvas-deep hover:text-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar reservas por estado">
                {(
                  [
                    { value: 'all', label: 'Todas' },
                    { value: 'confirmed', label: RESERVATION_STATUS_CONFIG.confirmed.label },
                    { value: 'seated', label: RESERVATION_STATUS_CONFIG.seated.label },
                    { value: 'no_show', label: RESERVATION_STATUS_CONFIG.no_show.label },
                    { value: 'canceled', label: RESERVATION_STATUS_CONFIG.canceled.label },
                  ] as Array<{ value: StatusFilter; label: string }>
                ).map((option) => {
                  const active = statusFilter === option.value;
                  const count = statusCounts[option.value];
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setStatusFilter(option.value)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold min-h-9 touch-manipulation transition-colors ${
                        active
                          ? 'border-ink bg-action text-white'
                          : 'border-line bg-surface text-ink-soft hover:bg-canvas-deep'
                      }`}
                    >
                      {option.label}
                      <span
                        className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ${
                          active ? 'bg-white/20 text-white' : 'bg-canvas-deep text-ink-muted'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-3 sm:p-4">
              {loadError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  <p>{loadError}</p>
                  <button
                    type="button"
                    onClick={() => setRefreshKey((key) => key + 1)}
                    className="mt-2 rounded-lg border border-rose-200 bg-surface px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    Reintentar
                  </button>
                </div>
              ) : loading && reservations.length === 0 ? (
                <p className="py-6 text-center text-sm text-ink-muted">Cargando reservas…</p>
              ) : dayReservations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line p-6 text-center">
                  <CalendarDays className="mx-auto h-8 w-8 text-ink-muted" />
                  <p className="mt-2 text-sm font-semibold text-ink-soft">
                    No hay reservas para este día
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Creá una con el botón “Nueva reserva” o presioná N.
                  </p>
                </div>
              ) : filteredDayReservations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line p-6 text-center">
                  <Search className="mx-auto h-8 w-8 text-ink-muted" />
                  <p className="mt-2 text-sm font-semibold text-ink-soft">
                    Ninguna reserva coincide con la búsqueda o el filtro
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setStatusFilter('all');
                    }}
                    className="mt-3 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink-soft transition-colors hover:bg-canvas-deep"
                  >
                    Limpiar filtros
                  </button>
                </div>
              ) : (
                <ul className="space-y-2">
                  {filteredDayReservations.map((reservation) => {
                    const status = RESERVATION_STATUS_CONFIG[reservation.status];
                    const busy = actionId === reservation.id;
                    return (
                      <li
                        key={reservation.id}
                        aria-busy={busy}
                        className="kitchen-card-in rounded-xl border border-line bg-surface p-3 shadow-sm transition-colors hover:border-line-soft"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-3">
                            <div className="shrink-0 rounded-lg bg-action px-2.5 py-1.5 text-center text-white">
                              <p className="text-sm font-bold leading-tight">
                                {reservation.time}
                              </p>
                              <p className="mt-0.5 text-[9px] text-white/70">
                                {durationLabel(reservation.durationMinutes)}
                              </p>
                            </div>
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-ink">
                                {reservation.customerName}
                              </p>
                              <p className="text-xs text-ink-muted">
                                Mesa {reservation.tableNumber} ·{' '}
                                {zoneName(reservation.zone)} · {reservation.partySize}{' '}
                                pers.
                              </p>
                              {reservation.customerPhone && (
                                <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-ink-muted">
                                  <Phone className="h-3 w-3" />
                                  <a
                                    href={`tel:${reservation.customerPhone.replace(/\s+/g, '')}`}
                                    aria-label={`Llamar a ${reservation.customerName}`}
                                    className="rounded transition-colors hover:text-brand-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-strong"
                                  >
                                    {reservation.customerPhone}
                                  </a>
                                </p>
                              )}
                              {reservation.notes && (
                                <p className="mt-1 text-xs italic text-ink-muted">
                                  {reservation.notes}
                                </p>
                              )}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${status.badgeClass}`}
                          >
                            {status.label}
                          </span>
                        </div>

                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {reservation.status === 'confirmed' && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void changeStatus(reservation, 'seated')}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold min-h-9 touch-manipulation text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50"
                              >
                                <Users className="h-3 w-3" />
                                Llegó
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void changeStatus(reservation, 'no_show')}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold min-h-9 touch-manipulation text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-50"
                              >
                                No asistió
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void changeStatus(reservation, 'canceled')}
                                className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas-deep px-2.5 py-1.5 text-[11px] font-semibold min-h-9 touch-manipulation text-ink-soft transition-colors hover:bg-canvas-deep disabled:opacity-50"
                              >
                                Cancelar
                              </button>
                            </>
                          )}
                          {(reservation.status === 'no_show' ||
                            reservation.status === 'canceled') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void changeStatus(reservation, 'confirmed')}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold min-h-9 touch-manipulation text-sky-800 transition-colors hover:bg-sky-100 disabled:opacity-50"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Reabrir
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openEdit(reservation)}
                            className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-semibold min-h-9 touch-manipulation text-ink-soft transition-colors hover:bg-canvas-deep disabled:opacity-50"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setDeleting(reservation)}
                            aria-label={`Eliminar reserva de ${reservation.customerName}`}
                            className="ml-auto inline-flex min-h-9 min-w-9 touch-manipulation items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-ink-muted transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>

      {modalOpen && (
        <Dialog
          open
          onClose={closeModal}
          labelledBy="reservation-form-title"
          dismissible={!saving}
          className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-surface shadow-2xl"
        >
            <div className="flex items-start justify-between gap-3 border-b border-line-soft p-5">
              <div>
                <h2
                  id="reservation-form-title"
                  className="text-lg font-bold text-ink"
                >
                  {editing ? 'Editar reserva' : 'Nueva reserva'}
                </h2>
                <p className="mt-1 text-xs text-ink-muted">
                  Se controla que la mesa no esté reservada en el mismo horario.
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={saving}
                aria-label="Cerrar"
                className="shrink-0 rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-canvas-deep hover:text-ink-soft disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-sm font-medium text-ink-soft">
                    Nombre del cliente
                  </span>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                    <input
                      value={form.customerName}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          customerName: event.target.value,
                        }))
                      }
                      maxLength={100}
                      autoFocus
                      placeholder="Ej. Ana Pérez"
                      className="w-full rounded-lg border border-line py-2 pl-9 pr-3 text-sm"
                    />
                  </div>
                </label>

                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-ink-soft">
                    Teléfono <span className="font-normal text-ink-muted">(opcional)</span>
                  </span>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                    <input
                      value={form.customerPhone}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          customerPhone: event.target.value,
                        }))
                      }
                      maxLength={30}
                      inputMode="tel"
                      placeholder="11 5555 5555"
                      className="w-full rounded-lg border border-line py-2 pl-9 pr-3 text-sm"
                    />
                  </div>
                </label>

                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-ink-soft">
                    Personas
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={MAX_PARTY_SIZE}
                    value={form.partySize}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        partySize: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-line px-3 py-2 text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-ink-soft">
                    Fecha
                  </span>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        date: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-line px-3 py-2 text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-ink-soft">
                    Hora
                  </span>
                  <input
                    type="time"
                    value={form.time}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        time: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-line px-3 py-2 text-sm"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-ink-soft">
                    Duración
                  </span>
                  <select
                    value={form.durationMinutes}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        durationMinutes: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                  >
                    {durationChoices.map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {durationLabel(minutes)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-ink-soft">
                    Mesa
                  </span>
                  <select
                    value={form.tableId}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        tableId: event.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                  >
                    <option value="">Elegí una mesa…</option>
                    {tableGroups.map((group) => (
                      <optgroup key={group.slug} label={group.name}>
                        {group.tables.map((table) => (
                          <option key={table.id} value={table.id}>
                            Mesa {table.number} · {table.seats} pers.
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>

                {editing && (
                  <label className="block">
                    <span className="mb-1 block text-sm font-medium text-ink-soft">
                      Estado
                    </span>
                    <select
                      value={form.status}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          status: event.target.value as ReservationStatus,
                        }))
                      }
                      className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                    >
                      <option value="confirmed">
                        {RESERVATION_STATUS_CONFIG.confirmed.label}
                      </option>
                      <option value="seated">
                        {RESERVATION_STATUS_CONFIG.seated.label}
                      </option>
                      <option value="no_show">
                        {RESERVATION_STATUS_CONFIG.no_show.label}
                      </option>
                      <option value="canceled">
                        {RESERVATION_STATUS_CONFIG.canceled.label}
                      </option>
                    </select>
                  </label>
                )}

                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-sm font-medium text-ink-soft">
                    Notas <span className="font-normal text-ink-muted">(opcional)</span>
                  </span>
                  <textarea
                    value={form.notes}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        notes: event.target.value,
                      }))
                    }
                    rows={2}
                    maxLength={500}
                    placeholder="Cumpleaños, silla para bebé, junto a la ventana…"
                    className="w-full resize-none rounded-lg border border-line px-3 py-2 text-sm"
                  />
                </label>
              </div>

              {formError && (
                <p
                  role="alert"
                  className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
                >
                  {formError}
                </p>
              )}

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink-soft transition-colors hover:bg-canvas-deep disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-action disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {editing ? 'Guardar cambios' : 'Crear reserva'}
                </button>
              </div>
            </form>
        </Dialog>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title={
          deleting ? `Eliminar reserva de ${deleting.customerName}` : 'Eliminar reserva'
        }
        message="La reserva se borra del calendario. Esta acción no se puede deshacer."
        confirmLabel="Eliminar reserva"
        danger
        busy={deleteBusy}
        onCancel={() => {
          if (!deleteBusy) setDeleting(null);
        }}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
