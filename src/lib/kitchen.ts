import type { Order, OrderItem, OrderStatus } from '@/types/order';

/* Lógica pura del tablero de cocina: urgencia, orden de la cola, tiempos y
   separación comida/bebidas. Vivir fuera de los componentes permite testearla. */

export type KitchenTab = 'active' | OrderStatus;

export type KitchenUrgency = 'normal' | 'warning' | 'critical';

export const KITCHEN_WARNING_MINUTES = 15;
export const KITCHEN_CRITICAL_MINUTES = 25;

export const KITCHEN_TABS: ReadonlyArray<{ id: KitchenTab; label: string }> = [
  { id: 'active', label: 'Activos' },
  { id: 'received', label: 'Recibidos' },
  { id: 'processing', label: 'En cocina' },
  { id: 'finished', label: 'Listos' },
  { id: 'canceled', label: 'Cancelados' },
];

const DRINK_NAME_PATTERN =
  /^(bebida|drink|refresco|café|coffee|jugo|agua|cerveza|vino|t[eé]|soda|cola|limonada)/i;

function parseTime(value: string | undefined | null): number {
  if (!value) return NaN;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : NaN;
}

function safeTime(value: string | undefined | null): number {
  const parsed = parseTime(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function getMinutesSince(
  value: string | undefined | null,
  now = Date.now(),
): number {
  const time = parseTime(value);
  if (!Number.isFinite(time)) return 0;
  return Math.max(0, (now - time) / 60000);
}

export function getKitchenUrgency(
  minutes: number,
  status: OrderStatus,
): KitchenUrgency {
  if (status === 'finished' || status === 'canceled') return 'normal';
  if (!Number.isFinite(minutes) || minutes < KITCHEN_WARNING_MINUTES) return 'normal';
  if (minutes >= KITCHEN_CRITICAL_MINUTES) return 'critical';
  return 'warning';
}

interface KitchenOrderLike {
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
  canceledAt?: string;
}

/* La cola activa se atiende por llegada (FIFO). Los históricos se muestran
   con lo más reciente arriba, usando el momento en que quedaron listos o se
   cancelaron, no la hora de creación. */
export function sortKitchenOrders<T extends KitchenOrderLike>(
  orders: T[],
  tab: KitchenTab,
): T[] {
  const list = [...orders];

  if (tab === 'finished') {
    return list.sort(
      (a, b) => safeTime(b.finishedAt ?? b.updatedAt) - safeTime(a.finishedAt ?? a.updatedAt),
    );
  }

  if (tab === 'canceled') {
    return list.sort(
      (a, b) => safeTime(b.canceledAt ?? b.updatedAt) - safeTime(a.canceledAt ?? a.updatedAt),
    );
  }

  return list.sort(
    (a, b) => safeTime(a.createdAt) - safeTime(b.createdAt),
  );
}

export interface KitchenCounts {
  active: number;
  received: number;
  processing: number;
  finished: number;
  canceled: number;
  attention: number;
  overdue: number;
}

export function getKitchenCounts(
  orders: KitchenOrderLike[],
  now = Date.now(),
): KitchenCounts {
  const counts: KitchenCounts = {
    active: 0,
    received: 0,
    processing: 0,
    finished: 0,
    canceled: 0,
    attention: 0,
    overdue: 0,
  };

  for (const order of orders) {
    if (order.status === 'finished') {
      counts.finished += 1;
      continue;
    }
    if (order.status === 'canceled') {
      counts.canceled += 1;
      continue;
    }

    counts.active += 1;
    if (order.status === 'received') counts.received += 1;
    if (order.status === 'processing') counts.processing += 1;

    const minutes = getMinutesSince(order.createdAt, now);
    if (minutes >= KITCHEN_CRITICAL_MINUTES) counts.overdue += 1;
    if (minutes >= KITCHEN_WARNING_MINUTES) counts.attention += 1;
  }

  return counts;
}

export function isDrinkItem(item: Pick<OrderItem, 'category' | 'name'>): boolean {
  return item.category === 'drink' || DRINK_NAME_PATTERN.test(item.name.trim());
}

export interface IndexedOrderItem {
  item: OrderItem;
  index: number;
}

export function partitionOrderItems(items: OrderItem[]): {
  food: IndexedOrderItem[];
  drinks: IndexedOrderItem[];
} {
  const food: IndexedOrderItem[] = [];
  const drinks: IndexedOrderItem[] = [];

  items.forEach((item, index) => {
    if (item.canceled) return;
    (isDrinkItem(item) ? drinks : food).push({ item, index });
  });

  return { food, drinks };
}

export interface OrderTiming {
  totalMs: number;
  receivedMs: number;
  processingMs: number;
}

export function getOrderTiming(
  order: Pick<
    Order,
    'status' | 'createdAt' | 'processingAt' | 'finishedAt' | 'canceledAt' | 'updatedAt'
  >,
  now = Date.now(),
): OrderTiming {
  const created = parseTime(order.createdAt);
  if (!Number.isFinite(created)) {
    return { totalMs: 0, receivedMs: 0, processingMs: 0 };
  }

  const processing = parseTime(order.processingAt);
  const finished = parseTime(order.finishedAt);
  const canceled = parseTime(order.canceledAt);

  let end = now;
  if (order.status === 'finished' && Number.isFinite(finished)) end = finished;
  if (order.status === 'canceled') {
    end = Number.isFinite(canceled) ? canceled : safeTime(order.updatedAt) || now;
  }

  const totalMs = Math.max(0, end - created);
  const receivedMs = Number.isFinite(processing)
    ? Math.max(0, processing - created)
    : totalMs;
  const processingMs = Number.isFinite(processing)
    ? Math.max(0, end - processing)
    : 0;

  return { totalMs, receivedMs, processingMs };
}

/* Formato compacto para cocina: MM:SS en la primera hora, luego Xh YYm. */
export function formatKitchenDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');

  return hours > 0 ? `${hours}h ${pad(minutes)}m` : `${pad(minutes)}:${pad(seconds)}`;
}

export function formatSyncAge(lastSyncAt: number | null, now = Date.now()): string {
  if (!lastSyncAt) return 'sin datos';
  const seconds = Math.max(0, Math.floor((now - lastSyncAt) / 1000));
  if (seconds < 5) return 'ahora';
  if (seconds < 60) return `hace ${seconds}s`;
  return `hace ${Math.floor(seconds / 60)}m`;
}
