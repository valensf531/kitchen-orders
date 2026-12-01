'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  Flame,
  Inbox,
  LayoutGrid,
  RefreshCw,
  Volume2,
  VolumeX,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { Order, OrderStatus } from '@/types/order';
import {
  KITCHEN_CRITICAL_MINUTES,
  KITCHEN_TABS,
  KITCHEN_WARNING_MINUTES,
  formatSyncAge,
  getKitchenCounts,
  getMinutesSince,
  sortKitchenOrders,
  type KitchenTab,
} from '@/lib/kitchen';
import { getOrderDisplayNumber } from '@/lib/order-number';
import { useNow } from '@/hooks/use-now';
import { useOnlineStatus } from '@/hooks/use-online-status';
import { OrderCard } from './OrderCard';

interface OrderListProps {
  orders: Order[];
  currentTab: KitchenTab;
  onTabChange: (tab: KitchenTab) => void;
  onStatusChange: (id: string, status: OrderStatus, reason?: string) => Promise<boolean>;
  onItemDelivered: (
    orderId: string,
    itemIndex: number,
    delivered: boolean,
  ) => Promise<boolean>;
  onRefresh: () => void;
  refreshing: boolean;
  liveConnected: boolean;
  lastSyncAt: number | null;
  soundEnabled: boolean;
  onToggleSound: () => void;
  notificationsEnabled: boolean;
  onEnableNotifications: () => void;
}

const TAB_ICONS: Record<KitchenTab, LucideIcon> = {
  active: LayoutGrid,
  received: Inbox,
  processing: Flame,
  finished: CheckCircle2,
  canceled: XCircle,
};

const EMPTY_STATE: Record<KitchenTab, { title: string; hint: string }> = {
  active: {
    title: 'No hay comandas activas',
    hint: 'Los pedidos del salón y del menú QR aparecen acá automáticamente.',
  },
  received: {
    title: 'No hay pedidos recibidos',
    hint: 'Las comandas nuevas quedan en espera hasta que alguien las empiece.',
  },
  processing: {
    title: 'Nada en cocina',
    hint: 'Cuando un pedido se empieza a preparar aparece en esta columna.',
  },
  finished: {
    title: 'Todavía no hay pedidos listos',
    hint: 'Los pedidos que marques como listos se guardan acá para consulta.',
  },
  canceled: {
    title: 'No hay pedidos cancelados',
    hint: 'Los pedidos cancelados quedan registrados con su motivo.',
  },
};

export function OrderList({
  orders,
  currentTab,
  onTabChange,
  onStatusChange,
  onItemDelivered,
  onRefresh,
  refreshing,
  liveConnected,
  lastSyncAt,
  soundEnabled,
  onToggleSound,
  notificationsEnabled,
  onEnableNotifications,
}: OrderListProps) {
  const now = useNow(5000);
  const online = useOnlineStatus();
  const [urgentOnly, setUrgentOnly] = useState(false);

  const counts = useMemo(() => getKitchenCounts(orders, now), [orders, now]);

  const filteredOrders = useMemo(() => {
    const filtered = orders.filter((order) => {
      if (currentTab === 'active') {
        return order.status === 'received' || order.status === 'processing';
      }
      return order.status === currentTab;
    });

    const narrowed =
      urgentOnly && currentTab === 'active'
        ? filtered.filter(
            (order) =>
              getMinutesSince(order.createdAt, now) >= KITCHEN_WARNING_MINUTES,
          )
        : filtered;

    return sortKitchenOrders(narrowed, currentTab);
  }, [orders, currentTab, urgentOnly, now]);

  const syncLabel = formatSyncAge(lastSyncAt, now);
  const activeLabel = `${counts.active} comanda${counts.active === 1 ? '' : 's'} en curso`;
  const currentTabLabel =
    KITCHEN_TABS.find((tab) => tab.id === currentTab)?.label ?? 'Comandas';

  const changeTab = (tab: KitchenTab) => {
    setUrgentOnly(false);
    onTabChange(tab);
  };

  const live = !online
    ? {
        label: 'Sin conexión',
        badge: 'border-rose-200 bg-rose-50 text-rose-600',
        dot: 'bg-rose-500',
      }
    : liveConnected
      ? {
          label: 'En vivo',
          badge: 'border-positive/30 bg-positive-soft text-positive',
          dot: 'bg-positive',
        }
      : {
          label: 'Reconectando',
          badge: 'border-amber-200 bg-amber-50 text-amber-700',
          dot: 'bg-amber-500',
        };

  const empty = EMPTY_STATE[currentTab];
  const EmptyIcon = TAB_ICONS[currentTab];

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur supports-[backdrop-filter]:bg-canvas/80">
        <div className="mx-auto max-w-[1600px] px-4 pb-2 pt-3 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">
                  Cocina
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${live.badge}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${live.dot}`} aria-hidden="true" />
                  {live.label}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-ink-muted">
                {counts.active === 0 ? 'Sin comandas en curso' : activeLabel}
                <span aria-hidden="true"> · </span>
                {lastSyncAt ? `Actualizado ${syncLabel}` : 'Conectando…'}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing || !online}
                aria-label="Actualizar pedidos"
                title="Actualizar pedidos"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-ink-soft transition-colors hover:bg-canvas-deep hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong focus-visible:ring-offset-2 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                onClick={onEnableNotifications}
                aria-pressed={notificationsEnabled}
                aria-label={
                  notificationsEnabled
                    ? 'Notificaciones activas'
                    : 'Activar notificaciones del navegador'
                }
                title={
                  notificationsEnabled
                    ? 'Notificaciones activas'
                    : 'Activar notificaciones del navegador'
                }
                className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong focus-visible:ring-offset-2 ${
                  notificationsEnabled
                    ? 'border-brand bg-brand text-ink'
                    : 'border-line bg-surface text-ink-muted hover:border-brand/40 hover:text-brand-strong'
                }`}
              >
                {notificationsEnabled ? (
                  <Bell className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <BellOff className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={onToggleSound}
                aria-pressed={soundEnabled}
                aria-label={
                  soundEnabled
                    ? 'Silenciar alerta de pedidos'
                    : 'Activar alerta sonora de pedidos'
                }
                title={
                  soundEnabled
                    ? 'Silenciar alerta de pedidos'
                    : 'Activar alerta sonora de pedidos'
                }
                className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong focus-visible:ring-offset-2 ${
                  soundEnabled
                    ? 'border-positive bg-positive text-white'
                    : 'border-line bg-surface text-ink-muted hover:border-positive/40 hover:text-positive'
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div
            className="mt-3 flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide"
            role="group"
            aria-label="Filtros de comandas"
          >
            {KITCHEN_TABS.map((tab) => {
              const Icon = TAB_ICONS[tab.id];
              const selected = currentTab === tab.id;
              const count = counts[tab.id];

              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => changeTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong focus-visible:ring-offset-2 ${
                    selected
                      ? 'border-ink bg-ink text-white shadow-sm'
                      : 'border-line bg-surface text-ink-soft hover:border-ink/20 hover:bg-canvas-deep'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {tab.label}
                  {count > 0 && (
                    <span
                      className={`min-w-5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        selected
                          ? 'bg-white/15 text-white'
                          : 'bg-canvas-deep text-ink-soft'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {currentTab === 'active' && counts.attention > 0 && (
            <div
              role="status"
              className={`mt-2 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                counts.overdue > 0
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-amber-200 bg-amber-50 text-amber-700'
              }`}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="min-w-0 flex-1 font-medium">
                {counts.overdue > 0 ? (
                  <>
                    <strong>{counts.overdue}</strong> pedido
                    {counts.overdue === 1 ? '' : 's'} con más de{' '}
                    {KITCHEN_CRITICAL_MINUTES} minutos
                  </>
                ) : (
                  <>
                    <strong>{counts.attention}</strong> pedido
                    {counts.attention === 1 ? '' : 's'} con más de{' '}
                    {KITCHEN_WARNING_MINUTES} minutos
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => setUrgentOnly((current) => !current)}
                className="shrink-0 rounded-full border border-ink/15 bg-white/60 px-2.5 py-1 font-bold transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-1"
              >
                {urgentOnly ? 'Ver todos' : 'Ver demorados'}
              </button>
            </div>
          )}

          {currentTab === 'active' && urgentOnly && counts.attention === 0 && (
            <button
              type="button"
              onClick={() => setUrgentOnly(false)}
              className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 text-xs font-semibold text-white"
            >
              Mostrando solo demorados
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}

          <p className="sr-only" role="status" aria-live="polite">
            {counts.active === 1
              ? '1 comanda activa'
              : `${counts.active} comandas activas`}
          </p>
        </div>
      </header>

      <div
        id="kitchen-order-grid"
        role="region"
        aria-label={currentTabLabel}
        className="mx-auto max-w-[1600px] px-4 py-4 sm:px-6"
      >
        {filteredOrders.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-canvas-deep text-ink-muted">
              <EmptyIcon className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="mt-3 font-bold text-ink">
              {urgentOnly && currentTab === 'active'
                ? 'No hay pedidos demorados'
                : empty.title}
            </p>
            <p className="mt-1 max-w-sm text-sm text-ink-muted">
              {urgentOnly && currentTab === 'active'
                ? `Todo lo que está en cocina lleva menos de ${KITCHEN_WARNING_MINUTES} minutos.`
                : empty.hint}
            </p>
            {urgentOnly && currentTab === 'active' && (
              <button
                type="button"
                onClick={() => setUrgentOnly(false)}
                className="mt-4 rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-strong focus-visible:ring-offset-2"
              >
                Ver todos los pedidos
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filteredOrders.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                orderNumber={getOrderDisplayNumber(order)}
                onStatusChange={onStatusChange}
                onItemDelivered={onItemDelivered}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
