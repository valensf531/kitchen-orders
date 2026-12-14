/* Reservas de mesas del salón. Las crea el personal (vendedores y admin);
   la cocina no tiene acceso. Se guarda una foto del número y la zona de la
   mesa para que la reserva siga legible si la mesa se elimina después. */

export const RESERVATION_STATUSES = [
  'confirmed',
  'seated',
  'no_show',
  'canceled',
] as const;

export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const RESERVATION_STATUS_CONFIG: Record<
  ReservationStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  confirmed: {
    label: 'Reservada',
    /* Tonos 100/800: legibles sobre fondo claro y, con los overrides de
       .dark, siguen funcionando sobre fondo oscuro. */
    badgeClass: 'border-emerald-300 bg-emerald-100 text-emerald-800',
    dotClass: 'bg-emerald-500',
  },
  seated: {
    label: 'En mesa',
    badgeClass: 'border-indigo-300 bg-indigo-100 text-indigo-800',
    dotClass: 'bg-indigo-500',
  },
  no_show: {
    label: 'No asistió',
    badgeClass: 'border-amber-300 bg-amber-100 text-amber-800',
    dotClass: 'bg-amber-500',
  },
  canceled: {
    label: 'Cancelada',
    /* Neutro del sistema: el gris pizarra quedaba lavado en claro. */
    badgeClass: 'border-line bg-canvas-deep text-ink-soft',
    dotClass: 'bg-ink-muted',
  },
};

export interface Reservation {
  id: string;
  customerName: string;
  customerPhone: string | null;
  partySize: number;
  /* Fecha local del restaurante en formato YYYY-MM-DD. */
  date: string;
  /* Hora local en formato HH:MM. */
  time: string;
  durationMinutes: number;
  tableId: string;
  tableNumber: number;
  zone: string;
  notes: string | null;
  status: ReservationStatus;
  createdBy: string | null;
  createdByName: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReservationInput {
  customerName: string;
  customerPhone: string | null;
  partySize: number;
  date: string;
  time: string;
  durationMinutes: number;
  tableId: string;
  notes: string | null;
  status: ReservationStatus;
}

export type ReservationUpdate = Partial<ReservationInput>;

/* Estados que bloquean la mesa en el control de solapamiento. */
export function blocksTable(status: ReservationStatus): boolean {
  return status === 'confirmed' || status === 'seated';
}
