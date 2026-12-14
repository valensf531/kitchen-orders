'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Clock, X } from 'lucide-react';
import type { Order } from '@/types/order';
import { KITCHEN_CRITICAL_MINUTES, getMinutesSince } from '@/lib/kitchen';
import { getOrderDisplayNumber } from '@/lib/order-number';
import { useNow } from '@/hooks/use-now';
import { useInstanceBranding } from '@/hooks/use-instance-branding';

interface NotificationManagerProps {
  orders: Order[];
}

export function NotificationManager({ orders }: NotificationManagerProps) {
  const now = useNow(15000);
  const branding = useInstanceBranding();
  const brandName = branding.name || 'Restaurante';
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const hasNotifiedRef = useRef<Set<string> | null>(null);

  const overdueOrders = useMemo(
    () =>
      orders.filter((order) => {
        if (order.status !== 'received' && order.status !== 'processing') return false;
        return getMinutesSince(order.createdAt, now) >= KITCHEN_CRITICAL_MINUTES;
      }),
    [orders, now],
  );

  useEffect(() => {
    /* La primera pasada solo registra lo que ya estaba vencido: abrir la app
       no debe disparar notificaciones de pedidos viejos. */
    if (hasNotifiedRef.current === null) {
      hasNotifiedRef.current = new Set(overdueOrders.map((order) => order.id));
      return;
    }

    const notified = hasNotifiedRef.current;
    const newOverdue = overdueOrders.filter((order) => !notified.has(order.id));
    if (newOverdue.length === 0) return;

    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(`${brandName} - Alerta`, {
        body: `${newOverdue.length} pedido${
          newOverdue.length > 1 ? 's' : ''
        } esperando más de ${KITCHEN_CRITICAL_MINUTES} minutos`,
        icon: '/api/public/branding/icon',
        tag: 'kitchen-alert',
      });
    }
    newOverdue.forEach((order) => notified.add(order.id));
  }, [brandName, overdueOrders]);

  const visibleOverdue = overdueOrders.filter((order) => !dismissed.has(order.id));

  if (visibleOverdue.length === 0) return null;

  return (
    <div className="fixed inset-x-4 bottom-24 z-50 toast-in sm:left-auto sm:max-w-sm">
      <div
        role="alert"
        className="rounded-2xl border border-rose-500/50 bg-gradient-to-br from-rose-600 to-rose-700 p-4 text-white shadow-2xl shadow-rose-500/30 backdrop-blur-sm"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 flex-shrink-0 animate-pulse items-center justify-center rounded-lg bg-surface/20">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold">¡Urgente!</p>
            <p className="text-sm text-rose-100">
              {visibleOverdue.length} pedido
              {visibleOverdue.length > 1 ? 's' : ''} con más de{' '}
              {KITCHEN_CRITICAL_MINUTES} minutos
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setDismissed((previous) => {
                const next = new Set(previous);
                visibleOverdue.forEach((order) => next.add(order.id));
                return next;
              })
            }
            aria-label="Cerrar notificación"
            className="rounded-lg p-1.5 transition-colors hover:bg-surface/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 space-y-2">
          {visibleOverdue.slice(0, 2).map((order) => (
            <div
              key={order.id}
              className="flex items-center gap-2 rounded-lg border border-white/10 bg-surface/10 p-2.5 backdrop-blur-sm"
            >
              <Clock className="h-4 w-4 text-rose-200" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  #{getOrderDisplayNumber(order)}
                  {order.tableNumber ? ` · Mesa ${order.tableNumber}` : ''}
                </p>
                <p className="text-xs text-rose-200">
                  {order.items.length} artículo{order.items.length > 1 ? 's' : ''}
                  {order.zone ? ` · ${order.zone.replace(/_/g, ' ')}` : ''}
                </p>
              </div>
            </div>
          ))}
          {visibleOverdue.length > 2 && (
            <p className="text-center text-xs text-rose-200">
              +{visibleOverdue.length - 2} más
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
