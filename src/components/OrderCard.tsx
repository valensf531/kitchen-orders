'use client';

import { memo, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Coffee,
  Loader2,
  MapPin,
  MessageSquare,
  StickyNote,
  UtensilsCrossed,
  X,
  XCircle,
} from 'lucide-react';
import type { Order, OrderStatus } from '@/types/order';
import { summarizeModifiers } from '@/lib/menu-options';
import {
  formatKitchenDuration,
  getKitchenUrgency,
  getMinutesSince,
  getOrderTiming,
  partitionOrderItems,
  type KitchenUrgency,
} from '@/lib/kitchen';
import { useAccess } from '@/hooks/use-access';
import { useNow } from '@/hooks/use-now';
import { ConfirmDialog } from './ConfirmDialog';

interface OrderCardProps {
  order: Order;
  orderNumber: number;
  onStatusChange: (id: string, status: OrderStatus, reason?: string) => Promise<boolean>;
  onItemDelivered?: (
    orderId: string,
    itemIndex: number,
    delivered: boolean,
  ) => Promise<boolean>;
}

const STATUS_META: Record<
  OrderStatus,
  { label: string; badge: string; bar: string }
> = {
  received: {
    label: 'Recibido',
    badge: 'bg-brand-soft text-brand-ink',
    bar: 'bg-brand',
  },
  processing: {
    label: 'En cocina',
    badge: 'bg-indigo-100 text-indigo-700',
    bar: 'bg-indigo-500',
  },
  finished: {
    label: 'Listo',
    badge: 'bg-positive-soft text-positive',
    bar: 'bg-positive',
  },
  canceled: {
    label: 'Cancelado',
    badge: 'bg-canvas-deep text-ink-muted',
    bar: 'bg-ink-muted',
  },
};

const URGENCY_META: Record<
  KitchenUrgency,
  { timer: string; border: string; strip: string; chip: string }
> = {
  normal: {
    timer: 'text-ink',
    border: 'border-line',
    strip: '',
    chip: '',
  },
  warning: {
    timer: 'text-amber-600',
    border: 'border-amber-200',
    strip: 'bg-amber-500',
    chip: 'bg-amber-100 text-amber-700',
  },
  critical: {
    timer: 'text-rose-600',
    border: 'border-rose-300 ring-1 ring-rose-100',
    strip: 'bg-rose-500',
    chip: 'bg-rose-100 text-rose-700',
  },
};

function formatZone(zone: string | undefined): string {
  return zone ? zone.replace(/_/g, ' ') : '';
}

export const OrderCard = memo(function OrderCard({
  order,
  orderNumber,
  onStatusChange,
  onItemDelivered,
}: OrderCardProps) {
  const isCompleted = order.status === 'finished' || order.status === 'canceled';
  const now = useNow(isCompleted ? 60000 : 1000);
  const { isKitchen, loaded: accessLoaded } = useAccess();
  /* La API rechaza cancelaciones de cocina: no mostramos un botón que va a
     fallar. Hasta que la sesión resuelve, se oculta (secure default). */
  const canCancel = accessLoaded && !isKitchen;

  const [statusBusy, setStatusBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [delivering, setDelivering] = useState<Set<number>>(new Set());
  const [pendingDeliveries, setPendingDeliveries] = useState<Map<number, boolean>>(
    new Map(),
  );

  const timing = useMemo(() => getOrderTiming(order, now), [order, now]);
  const minutes = getMinutesSince(order.createdAt, now);
  const urgency = getKitchenUrgency(minutes, order.status);
  const statusMeta = STATUS_META[order.status];
  const urgencyMeta = URGENCY_META[urgency];

  const { food, drinks } = useMemo(
    () => partitionOrderItems(order.items),
    [order.items],
  );

  const serverDelivered = useMemo(() => {
    const delivered = new Set<number>();
    order.items.forEach((item, index) => {
      if (item.delivered) delivered.add(index);
    });
    return delivered;
  }, [order.items]);

  useEffect(() => {
    setPendingDeliveries((previous) => {
      if (previous.size === 0) return previous;
      let changed = false;
      const next = new Map(previous);
      previous.forEach((value, index) => {
        if (serverDelivered.has(index) === value) {
          next.delete(index);
          changed = true;
        }
      });
      return changed ? next : previous;
    });
  }, [serverDelivered]);

  const isDelivered = (index: number) =>
    pendingDeliveries.has(index)
      ? Boolean(pendingDeliveries.get(index))
      : serverDelivered.has(index);

  const deliveredDrinks = drinks.filter(({ index }) => isDelivered(index)).length;
  const pendingDrinks = drinks.length - deliveredDrinks;
  const foodItemCount = food.reduce((sum, { item }) => sum + item.quantity, 0);
  const canceledItems = order.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.canceled);

  const stageLabel =
    order.status === 'received'
      ? 'Esperando inicio'
      : order.status === 'processing'
        ? timing.processingMs > 0
          ? `En cocina ${formatKitchenDuration(timing.processingMs)}`
          : 'En cocina'
        : order.status === 'finished'
          ? order.finishedByName
            ? `Listo por ${order.finishedByName}`
            : 'Listo para servir'
          : order.canceledByName
            ? `Cancelado por ${order.canceledByName}`
            : 'Pedido cancelado';

  const changeStatus = async (status: OrderStatus, reason?: string) => {
    if (statusBusy) return;
    setStatusBusy(true);
    try {
      await onStatusChange(order.id, status, reason);
    } finally {
      setStatusBusy(false);
    }
  };

  const toggleDrink = async (index: number) => {
    if (isCompleted || delivering.has(index) || !onItemDelivered) return;
    const next = !isDelivered(index);

    setPendingDeliveries((previous) => new Map(previous).set(index, next));
    setDelivering((previous) => new Set(previous).add(index));

    try {
      const ok = await onItemDelivered(order.id, index, next);
      if (!ok) {
        setPendingDeliveries((previous) => {
          const copy = new Map(previous);
          copy.delete(index);
          return copy;
        });
      }
    } finally {
      setDelivering((previous) => {
        const copy = new Set(previous);
        copy.delete(index);
        return copy;
      });
    }
  };

  const displayNumber = String(orderNumber).padStart(3, '0');
  const zone = formatZone(order.zone);
  const isDrinkEditable = !isCompleted && Boolean(onItemDelivered);

  return (
    <article
      aria-label={`Pedido ${displayNumber}${order.tableNumber ? `, mesa ${order.tableNumber}` : ''}, ${statusMeta.label}`}
      className={`kitchen-card-in flex h-full flex-col overflow-hidden rounded-2xl border bg-surface shadow-soft transition-shadow hover:shadow-lift ${urgencyMeta.border} ${
        isCompleted ? 'bg-surface/80' : ''
      }`}
    >
      <div
        className={`h-1 w-full ${
          urgency === 'normal' ? statusMeta.bar : urgencyMeta.strip
        }`}
      />

      <header className="flex items-start justify-between gap-3 px-4 pt-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-ink-muted">
            Comanda
          </p>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
            <h2 className="text-2xl font-black leading-none tracking-tight text-ink">
              #{displayNumber}
            </h2>
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${statusMeta.badge}`}
            >
              {statusMeta.label}
            </span>
          </div>
          <p className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-ink-soft">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
            <span className="truncate">
              {order.tableNumber
                ? `Mesa ${order.tableNumber}`
                : order.customerName || 'Sin mesa'}
            </span>
            {zone && <span className="truncate font-normal text-ink-muted">· {zone}</span>}
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-end">
          {urgency !== 'normal' && (
            <span
              className={`mb-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${urgencyMeta.chip}`}
            >
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              {urgency === 'critical' ? 'Urgente' : 'Demorado'}
            </span>
          )}
          <p
            className={`font-mono text-2xl font-bold leading-none tabular-nums ${
              isCompleted ? 'text-ink-soft' : urgencyMeta.timer
            }`}
          >
            {formatKitchenDuration(timing.totalMs)}
          </p>
          <p className="mt-1 text-[10px] uppercase tracking-wide text-ink-muted">
            {isCompleted ? 'tiempo total' : 'en curso'}
          </p>
        </div>
      </header>

      {food.length === 0 ? (
        <p className="mx-4 mt-3 rounded-lg border border-line-soft bg-surface px-3 py-2 text-xs font-medium text-ink-muted">
          {drinks.length > 0 ? 'Comanda solo de bebidas' : 'Sin ítems activos'}
        </p>
      ) : (
        <section className="mx-4 mt-3 overflow-hidden rounded-xl border border-line">
          <header className="flex items-center gap-2 bg-ink px-3 py-2 text-white">
            <UtensilsCrossed className="h-4 w-4 text-brand" aria-hidden="true" />
            <span className="text-[11px] font-bold uppercase tracking-[0.16em]">
              {isCompleted ? 'Comida' : 'A preparar'}
            </span>
            <span className="ml-auto rounded-full bg-surface/15 px-2 py-0.5 text-[10px] font-bold">
              {foodItemCount} ítem{foodItemCount === 1 ? '' : 's'}
            </span>
          </header>

          <ul className="divide-y divide-line-soft bg-surface">
            {food.map(({ item, index }) => (
              <li key={index} className="flex items-start gap-3 px-3 py-3">
                <span className="flex h-9 min-w-9 shrink-0 items-center justify-center rounded-lg bg-brand px-1.5 text-sm font-black text-ink">
                  ×{item.quantity}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold leading-snug text-ink sm:text-lg">
                    {item.name}
                  </p>
                  {(item.modifiers?.length ?? 0) > 0 && (
                    <p className="mt-1 text-sm font-semibold leading-snug text-brand-ink">
                      {summarizeModifiers(item.modifiers)}
                    </p>
                  )}
                  {item.notes && (
                    <p className="mt-1 flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold leading-snug text-amber-800">
                      <StickyNote className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                      {item.notes}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canceledItems.length > 0 && (
        <div className="mx-4 mt-2 rounded-xl border border-line bg-canvas-deep px-3 py-2">
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-ink-muted">
            <XCircle className="h-3 w-3" aria-hidden="true" />
            Cancelado
          </p>
          <ul className="mt-1 space-y-1">
            {canceledItems.map(({ item, index }) => (
              <li key={index} className="text-xs leading-snug text-ink-muted">
                <span className="line-through">
                  {item.quantity}× {item.name}
                </span>
                {item.cancelReason ? ` · ${item.cancelReason}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {order.notes && (
        <div className="mx-4 mt-2 rounded-xl border border-brand/30 bg-brand-soft/60 px-3 py-2">
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-brand-ink">
            <MessageSquare className="h-3 w-3" aria-hidden="true" />
            Nota de la comanda
          </p>
          <p className="mt-1 text-sm leading-snug text-ink">{order.notes}</p>
        </div>
      )}

      {drinks.length > 0 && (
        <div className="mx-4 mt-2 rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
          <div className="flex items-center gap-1.5">
            <Coffee className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
            <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700">
              Bebidas
            </span>
            <span className="ml-auto rounded-full bg-surface/70 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
              {deliveredDrinks}/{drinks.length} entregadas
            </span>
          </div>

          <ul className="mt-1.5 space-y-1">
            {drinks.map(({ item, index }) => {
              const delivered = isDelivered(index);
              const busy = delivering.has(index);
              return (
                <li key={index}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={delivered}
                    aria-label={`${delivered ? 'Desmarcar' : 'Marcar'} ${item.name} como entregada`}
                    onClick={() => void toggleDrink(index)}
                    disabled={!isDrinkEditable || busy}
                    className={`flex w-full items-start gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong focus-visible:ring-offset-1 disabled:cursor-default ${
                      delivered
                        ? 'border-positive/30 bg-positive-soft'
                        : 'border-line bg-surface hover:border-amber-300'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors ${
                        delivered
                          ? 'border-positive bg-positive text-white'
                          : 'border-amber-300 bg-surface'
                      } ${busy ? 'opacity-60' : ''}`}
                    >
                      {busy ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : delivered ? (
                        <Check className="h-3 w-3" aria-hidden="true" />
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`flex items-center gap-2 text-sm font-medium ${
                          delivered ? 'text-positive' : 'text-ink'
                        }`}
                      >
                        <span className={`truncate ${delivered ? 'line-through' : ''}`}>
                          {item.name}
                        </span>
                        <span className="ml-auto shrink-0 rounded bg-surface/70 px-1.5 py-0.5 text-[10px] font-bold text-ink-soft">
                          ×{item.quantity}
                        </span>
                      </span>
                      {(item.modifiers?.length ?? 0) > 0 && (
                        <span
                          className={`mt-0.5 block text-[11px] ${
                            delivered ? 'text-positive/70' : 'text-brand-ink'
                          }`}
                        >
                          {summarizeModifiers(item.modifiers)}
                        </span>
                      )}
                      {item.notes && (
                        <span className="mt-0.5 block text-[11px] italic leading-snug text-ink-soft">
                          “{item.notes}”
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {order.status === 'canceled' && order.cancelReason && (
        <div className="mx-4 mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2">
          <p className="text-[10px] font-bold uppercase tracking-wide text-rose-600">
            Motivo de cancelación
          </p>
          <p className="mt-0.5 text-sm leading-snug text-rose-800">
            {order.cancelReason}
          </p>
        </div>
      )}

      <div className="mt-auto px-4 pb-4 pt-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-ink-muted">
          <span className="flex items-center gap-1">
            <Clock className="h-3 w-3" aria-hidden="true" />
            {stageLabel}
          </span>
          <span className="flex items-center gap-2">
            {order.status === 'processing' && order.startedByName && (
              <span>Inició {order.startedByName}</span>
            )}
            {order.status === 'processing' && pendingDrinks > 0 && (
              <span className="font-semibold text-amber-600">
                {pendingDrinks} bebida{pendingDrinks > 1 ? 's' : ''} pendiente
                {pendingDrinks > 1 ? 's' : ''}
              </span>
            )}
          </span>
        </div>

        {order.status === 'received' && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void changeStatus('processing')}
              disabled={statusBusy}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-3 py-2.5 text-sm font-bold text-ink transition-colors hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong focus-visible:ring-offset-2 disabled:opacity-60"
            >
              {statusBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ChefHat className="h-4 w-4" aria-hidden="true" />
              )}
              Empezar
            </button>
            {canCancel && (
              <button
                type="button"
                onClick={() => setCancelOpen(true)}
                disabled={statusBusy}
                aria-label="Cancelar pedido"
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-semibold text-ink-soft transition-colors hover:bg-canvas-deep hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 disabled:opacity-60"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Cancelar</span>
              </button>
            )}
          </div>
        )}

        {order.status === 'processing' && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void changeStatus('finished')}
              disabled={statusBusy}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-positive px-3 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-positive focus-visible:ring-offset-2 disabled:opacity-60"
            >
              {statusBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              Marcar listo
            </button>
            {canCancel && (
              <button
                type="button"
                onClick={() => setCancelOpen(true)}
                disabled={statusBusy}
                aria-label="Cancelar pedido"
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-semibold text-ink-soft transition-colors hover:bg-canvas-deep hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 disabled:opacity-60"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Cancelar</span>
              </button>
            )}
          </div>
        )}

        {order.status === 'finished' && (
          <div className="flex items-center justify-center gap-2 rounded-xl bg-positive-soft py-2.5 text-sm font-bold text-positive">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Listo para servir
          </div>
        )}

        {order.status === 'canceled' && (
          <div className="flex items-center justify-center gap-2 rounded-xl bg-canvas-deep py-2.5 text-sm font-bold text-ink-muted">
            <XCircle className="h-4 w-4" aria-hidden="true" />
            Pedido cancelado
          </div>
        )}
      </div>

      {cancelOpen && (
        <ConfirmDialog
          open
          title={`Cancelar pedido #${displayNumber}`}
          message="Se quita de la cuenta de la mesa. El motivo queda registrado para auditoría."
          inputLabel="Motivo"
          inputPlaceholder="Ej. el cliente se fue, error de carga…"
          multiline
          confirmLabel="Cancelar pedido"
          cancelLabel="Volver"
          danger
          onCancel={() => setCancelOpen(false)}
          onConfirm={(reason) => {
            setCancelOpen(false);
            void changeStatus('canceled', reason.trim() || undefined);
          }}
        />
      )}
    </article>
  );
});
