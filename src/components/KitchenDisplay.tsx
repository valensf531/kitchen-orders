'use client';

import { Order } from '@/types/order';
import { Zone } from '@/types/table';
import { NotificationManager } from './NotificationManager';
import { OrderList } from './OrderList';
import { Sidebar, SidebarSection, KitchenTab, DiningTab } from './Sidebar';
import { TableManagement } from './TableManagement';
import { DiningRoom } from './DiningRoom';
import { SettingsPage, type ConfigTab } from './SettingsPage';
import { SetupAssistant, type SetupTarget } from './SetupAssistant';
import { PreferencesDialog } from './PreferencesDialog';
import { usePreferences } from './PreferencesProvider';
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Bell, BellOff, Volume2, VolumeX, X, AlertCircle } from 'lucide-react';
import { CashierDashboard } from './CashierDashboard';
import { StatsDashboard } from './StatsDashboard';
import { ReservationsPanel } from './ReservationsPanel';
import { useNewOrderSound, playSound } from '@/hooks/use-new-order-sound';
import { useOnlineStatus } from '@/hooks/use-online-status';
import { useAccess } from '@/hooks/use-access';
import { useReservationsEnabled } from '@/hooks/use-reservations-enabled';
import { useWakeLock } from '@/hooks/use-wake-lock';
import { getOrderDisplayNumber } from '@/lib/order-number';
import { getKitchenCounts } from '@/lib/kitchen';
import { useInstanceBranding } from '@/hooks/use-instance-branding';

export function KitchenDisplay({
  initialOrders,
  initialZones,
}: {
  /* Carga inicial resuelta por el Server Component de la página. */
  initialOrders?: Order[];
  initialZones?: Zone[];
} = {}) {
  const hasInitialData = initialOrders !== undefined && initialZones !== undefined;
  const [orders, setOrders] = useState<Order[]>(initialOrders ?? []);
  const [zones, setZones] = useState<Zone[]>(initialZones ?? []);
  const [loading, setLoading] = useState(!hasInitialData);
  const [hydrated, setHydrated] = useState(hasInitialData);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [activeSection, setActiveSection] = useState<SidebarSection>('kitchen');
  const [activeKitchenTab, setActiveKitchenTab] = useState<KitchenTab>('active');
  const [activeDiningTab, setActiveDiningTab] = useState<DiningTab>('orders');
  const [settingsTab, setSettingsTab] = useState<ConfigTab>('brand');
  const [diningSeed, setDiningSeed] = useState<{
    zone: string;
    tableNumber: number;
  } | null>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [readyNotice, setReadyNotice] = useState<Order | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const finishedSeenRef = useRef<Set<string> | null>(null);
  const readyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ordersInFlightRef = useRef(false);

  const online = useOnlineStatus();
  const { preferences, updatePreferences } = usePreferences();
  const soundEnabled = preferences.soundEnabled;
  const soundTone = preferences.soundTone;
  const { isAdmin, isKitchen, loaded: accessLoaded } = useAccess();
  const reservationsModule = useReservationsEnabled();
  const branding = useInstanceBranding();
  const brandName = branding.name || 'Restaurante';
  const brandInitial = brandName.charAt(0).toUpperCase();
  const ordersKey = useMemo(
    () => orders.map((order) => order.id).join(','),
    [orders],
  );
  useNewOrderSound(ordersKey, soundEnabled, soundTone);
  useWakeLock();

  useEffect(() => {
    setNotificationsEnabled(
      'Notification' in window && Notification.permission === 'granted',
    );
  }, []);

  const toggleSound = () => {
    const next = !soundEnabled;
    void updatePreferences({ soundEnabled: next }).then((result) => {
      if (!result.ok) {
        setActionError(
          result.error ?? 'No se pudo guardar la preferencia de sonido.',
        );
      }
    });
    /* Un beep de prueba confirma que el audio funciona y desbloquea el
       contexto en el gesto del usuario. */
    if (next) playSound(soundTone);
  };

  const fetchOrders = useCallback(async (showIndicator = false) => {
    /* Evita requests solapadas si una tarda más que el intervalo. */
    if (ordersInFlightRef.current) return;
    ordersInFlightRef.current = true;
    if (showIndicator) setRefreshing(true);
    try {
      const res = await fetch('/api/orders?active=1');
      /* 304 (ETag sin cambios): no hay cuerpo que parsear. */
      if (res.status === 304) {
        setHydrated(true);
        setLastSyncAt(Date.now());
        return;
      }
      if (!res.ok) throw new Error(`Error ${res.status}`);
      const data = await res.json();
      const next = data.orders || [];
      /* Evita re-renderizar toda la pantalla si no cambió nada. */
      setOrders(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      setHydrated(true);
      setLastSyncAt(Date.now());
    } catch (error) {
      console.error('Failed to fetch orders:', error);
    } finally {
      ordersInFlightRef.current = false;
      if (showIndicator) setRefreshing(false);
      setLoading(false);
    }
  }, []);

  const fetchZones = useCallback(async () => {
    try {
      const res = await fetch('/api/zones');
      const data = await res.json();
      const next = data.zones || [];
      setZones(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch (error) {
      console.error('Failed to fetch zones:', error);
    }
  }, []);

  useEffect(() => {
    fetchOrders();
    fetchZones();
    /* El polling queda como respaldo; con SSE conectado baja a 15s.
       No consultamos con la tablet en segundo plano ni sin red. */
    const interval = setInterval(() => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      void fetchOrders();
    }, liveConnected ? 15000 : 5000);
    /* Las zonas cambian poco: alcanza con refrescarlas cada 30s. */
    const zonesInterval = setInterval(() => {
      if (document.visibilityState === 'visible') void fetchZones();
    }, 30000);
    return () => {
      clearInterval(interval);
      clearInterval(zonesInterval);
    };
  }, [fetchOrders, fetchZones, liveConnected]);

  /* Al volver a la tablet o recuperar la red, pedimos datos de inmediato:
     el polling puede haber quedado atrasado mientras estaba dormida. */
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void fetchOrders();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [fetchOrders]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('EventSource' in window)) return;

    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const connect = () => {
      source = new EventSource('/api/orders/stream');
      source.onopen = () => {
        if (!stopped) setLiveConnected(true);
      };
      source.addEventListener('orders', (event) => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as { orders?: Order[] };
          const next = data.orders ?? [];
          setOrders((prev) =>
            JSON.stringify(prev) === JSON.stringify(next) ? prev : next,
          );
          setHydrated(true);
          setLastSyncAt(Date.now());
          setLoading(false);
        } catch {
          /* mensaje inválido: seguimos con el polling */
        }
      });
      source.onerror = () => {
        if (!stopped) setLiveConnected(false);
        source?.close();
        if (!stopped) retry = setTimeout(connect, 5000);
      };
    };

    connect();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      source?.close();
    };
  }, []);

  useEffect(() => {
    /* Sin el primer payload no podemos distinguir un pedido viejo de uno
       nuevo: sembramos la lista recién cuando llegan datos reales. */
    if (!hydrated) return;

    const finished = orders.filter((order) => order.status === 'finished');
    if (finishedSeenRef.current === null) {
      finishedSeenRef.current = new Set(finished.map((order) => order.id));
      return;
    }

    const seen = finishedSeenRef.current;
    const newReady = finished.filter((order) => !seen.has(order.id));
    finished.forEach((order) => seen.add(order.id));
    if (newReady.length === 0 || !accessLoaded || isKitchen) return;

    const latest = newReady[0];
    setReadyNotice(latest);
    if (soundEnabled) playSound(soundTone);
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification('Pedido listo para entregar', {
        body: `Pedido #${getOrderDisplayNumber(latest)} · ${
          latest.tableNumber ? `Mesa ${latest.tableNumber}` : latest.customerName || 'Mostrador'
        }`,
        icon: '/api/public/branding/icon',
        tag: `ready-${latest.id}`,
      });
    }
    if (readyTimerRef.current) clearTimeout(readyTimerRef.current);
    readyTimerRef.current = setTimeout(() => setReadyNotice(null), 12000);
  }, [orders, hydrated, accessLoaded, isKitchen, soundEnabled, soundTone]);

  useEffect(
    () => () => {
      if (readyTimerRef.current) clearTimeout(readyTimerRef.current);
    },
    [],
  );

  const enableNotifications = async () => {
    if (!('Notification' in window)) {
      setActionError('Este navegador no permite notificaciones.');
      return;
    }
    if (Notification.permission === 'granted') {
      setNotificationsEnabled(true);
      return;
    }
    if (Notification.permission === 'denied') {
      setActionError(
        'Las notificaciones están bloqueadas. Habilitalas desde la configuración del navegador.',
      );
      return;
    }
    const permission = await Notification.requestPermission();
    setNotificationsEnabled(permission === 'granted');
    if (permission !== 'granted') {
      setActionError('No se otorgó permiso para las notificaciones.');
    }
  };

  const handleStatusChange = useCallback(
    async (id: string, status: string, reason?: string): Promise<boolean> => {
      setActionError(null);
      try {
        const res = await fetch(`/api/orders/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status, reason }),
        });
        if (res.ok) {
          /* La respuesta ya trae el pedido actualizado: aplicarlo evita
             esperar el próximo polling para reflejar el cambio. */
          const data = await res.json().catch(() => null);
          const updated = data?.order as Order | undefined;
          if (updated) {
            setOrders((previous) =>
              previous.map((order) => (order.id === updated.id ? updated : order)),
            );
          }
          setLastSyncAt(Date.now());
          return true;
        }

        const errorData = await res.json().catch(() => null);
        const message = errorData?.error || 'No se pudo actualizar el pedido';
        console.error('Failed to update order:', errorData, 'Order ID:', id);
        setActionError(message);
        return false;
      } catch (error) {
        console.error('Failed to update order:', error);
        setActionError('Error de red. Revisá tu conexión e intentá de nuevo.');
        return false;
      }
    },
    [],
  );

  const handleItemDelivered = useCallback(
    async (
      orderId: string,
      itemIndex: number,
      delivered: boolean,
    ): Promise<boolean> => {
      setActionError(null);
      try {
        const res = await fetch(`/api/orders/${orderId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ itemDelivered: { index: itemIndex, delivered } }),
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          const updated = data?.order as Order | undefined;
          if (updated) {
            setOrders((previous) =>
              previous.map((order) => (order.id === updated.id ? updated : order)),
            );
          }
          setLastSyncAt(Date.now());
          return true;
        }

        const text = await res.text();
        console.error('Failed to update item delivery:', text || res.statusText);
        setActionError('No se pudo marcar la bebida. Intentá de nuevo.');
        return false;
      } catch (error) {
        console.error('Failed to update item delivery:', error);
        setActionError('Error de red. Revisá tu conexión e intentá de nuevo.');
        return false;
      }
    },
    [],
  );

  const counts = useMemo(() => getKitchenCounts(orders), [orders]);
  const {
    active: activeOrdersCount,
    received: receivedCount,
    processing: processingCount,
    finished: finishedCount,
    canceled: canceledCount,
  } = counts;
  const showFloatingAlertControls =
    activeSection === 'dining' || activeSection === 'cashier';

  /* "Tomar pedido" desde el plano abre Salón con la zona y mesa listas. */
  const handleStartOrder = useCallback((zone: string, tableNumber: number) => {
    setDiningSeed({ zone, tableNumber });
    setActiveSection('dining');
    setActiveDiningTab('orders');
  }, []);

  /* Navegar por el sidebar a Salón descarta la preselección anterior. */
  const handleDiningTabChange = useCallback((tab: DiningTab) => {
    setDiningSeed(null);
    setActiveDiningTab(tab);
  }, []);

  const handleOpenCashier = useCallback(() => {
    setActiveSection('cashier');
  }, []);

  const handleSetupNavigate = useCallback((target: SetupTarget) => {
    if (target.section === 'settings') {
      setSettingsTab(target.tab);
      setActiveSection('settings');
      return;
    }
    setDiningSeed(null);
    setActiveDiningTab(target.zone);
    setActiveSection('dining');
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <div className="text-center">
          {branding.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo del local (data URL o externo); next/image no aplica.
            <img
              src={branding.logoUrl}
              alt={brandName}
              className="mx-auto mb-4 h-16 w-16 rounded-xl border border-line bg-surface object-contain"
            />
          ) : (
            <span className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-xl bg-teal-50 text-2xl font-black text-teal-700">
              {brandInitial}
            </span>
          )}
          <p className="text-ink-muted font-medium">Cargando...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas">
      <Sidebar
        activeSection={activeSection}
        onSectionChange={setActiveSection}
        activeKitchenTab={activeKitchenTab}
        onKitchenTabChange={setActiveKitchenTab}
        activeDiningTab={activeDiningTab}
        onDiningTabChange={handleDiningTabChange}
        activeOrdersCount={activeOrdersCount}
        receivedCount={receivedCount}
        processingCount={processingCount}
        finishedCount={finishedCount}
        canceledCount={canceledCount}
        onOpenPreferences={() => setPreferencesOpen(true)}
        zones={zones}
      />

      {!online && (
        <div className="fixed inset-x-0 top-0 z-[60] bg-rose-600 text-white text-center text-sm font-medium py-1.5 px-4 shadow-lg">
          Sin conexión. Los pedidos no se actualizan hasta que vuelva la red.
        </div>
      )}

      {showFloatingAlertControls && (
        <div className="fixed top-4 right-4 z-40 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void enableNotifications()}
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
            className={`flex h-10 w-10 items-center justify-center rounded-full border shadow-soft transition-colors ${
              notificationsEnabled
                ? 'border-brand bg-brand text-ink'
                : 'border-line bg-surface text-ink-muted hover:text-brand-strong'
            }`}
          >
            {notificationsEnabled ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={toggleSound}
            aria-pressed={soundEnabled}
            aria-label={soundEnabled ? 'Silenciar alerta de pedidos' : 'Activar alerta sonora de pedidos'}
            title={soundEnabled ? 'Silenciar alerta de pedidos' : 'Activar alerta sonora de pedidos'}
            className={`flex h-10 w-10 items-center justify-center rounded-full border shadow-soft transition-colors ${
              soundEnabled
                ? 'border-positive bg-positive text-white'
                : 'border-line bg-surface text-ink-muted hover:text-positive'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>
        </div>
      )}

      {readyNotice && !isKitchen && (
        <div
          role="status"
          className="fixed bottom-24 left-4 z-50 max-w-sm rounded-2xl border border-positive/30 bg-surface p-4 shadow-lift"
        >
          <p className="text-xs font-bold uppercase tracking-wide text-positive">
            Pedido listo
          </p>
          <p className="mt-1 font-bold text-ink">
            #{getOrderDisplayNumber(readyNotice)}
            {readyNotice.tableNumber
              ? ` · Mesa ${readyNotice.tableNumber}`
              : readyNotice.customerName
                ? ` · ${readyNotice.customerName}`
                : ''}
            {readyNotice.zone ? ` · ${readyNotice.zone.replace(/_/g, ' ')}` : ''}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveSection('dining');
                handleDiningTabChange('orders');
                setReadyNotice(null);
              }}
              className="rounded-lg bg-positive px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-700"
            >
              Ir a Salón
            </button>
            <button
              type="button"
              onClick={() => setReadyNotice(null)}
              className="rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink-soft transition-colors hover:bg-canvas-deep"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      <main
        className={`lg:ml-64 min-h-screen pb-24 lg:pb-0 ${
          showFloatingAlertControls ? 'pt-16' : ''
        }`}
      >
        <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[100] focus:px-4 focus:py-2 focus:bg-indigo-600 focus:text-white focus:rounded-lg">
          Saltar al contenido principal
        </a>
        
        <div id="main-content">
          {accessLoaded && isAdmin && (
            <SetupAssistant
              activeSection={activeSection}
              onNavigate={handleSetupNavigate}
            />
          )}

          {actionError && (
            <div
              role="alert"
              className="mx-4 mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-danger-soft p-3 text-sm text-rose-700 sm:mx-6"
            >
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
              <p className="flex-1">{actionError}</p>
              <button
                type="button"
                onClick={() => setActionError(null)}
                aria-label="Cerrar error"
                className="rounded-lg p-1 hover:bg-rose-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {activeSection === 'settings' ? (
            !accessLoaded ? (
              <div className="p-6 text-center text-ink-muted">Cargando...</div>
            ) : isAdmin ? (
              <SettingsPage initialTab={settingsTab} />
            ) : (
              <div className="p-6 max-w-md mx-auto">
                <div className="bg-surface rounded-xl border border-line p-8 text-center">
                  <p className="font-bold text-ink">Sin acceso</p>
                  <p className="text-sm text-ink-muted mt-1">
                    La configuración está reservada a administradores.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('kitchen')}
                    className="mt-4 px-4 py-2 bg-action text-white rounded-lg text-sm font-medium"
                  >
                    Ir a Cocina
                  </button>
                </div>
              </div>
            )
          ) : activeSection === 'stats' ? (
            !accessLoaded ? (
              <div className="p-6 text-center text-ink-muted">Cargando...</div>
            ) : isAdmin ? (
              <StatsDashboard />
            ) : (
              <div className="p-6 max-w-md mx-auto">
                <div className="bg-surface rounded-xl border border-line p-8 text-center">
                  <p className="font-bold text-ink">Sin acceso</p>
                  <p className="text-sm text-ink-muted mt-1">
                    Las estadísticas están reservadas a administradores.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('kitchen')}
                    className="mt-4 px-4 py-2 bg-action text-white rounded-lg text-sm font-medium"
                  >
                    Ir a Cocina
                  </button>
                </div>
              </div>
            )
          ) : activeSection === 'kitchen' ? (
            <OrderList
              orders={orders}
              currentTab={activeKitchenTab}
              onTabChange={setActiveKitchenTab}
              onStatusChange={handleStatusChange}
              onItemDelivered={handleItemDelivered}
              onRefresh={() => void fetchOrders(true)}
              refreshing={refreshing}
              liveConnected={liveConnected}
              lastSyncAt={lastSyncAt}
              soundEnabled={soundEnabled}
              onToggleSound={toggleSound}
              notificationsEnabled={notificationsEnabled}
              onEnableNotifications={() => void enableNotifications()}
            />
          ) : activeSection === 'cashier' ? (
            !accessLoaded ? (
              <div className="p-6 text-center text-ink-muted">Cargando...</div>
            ) : isKitchen ? (
              <div className="p-6 max-w-md mx-auto">
                <div className="bg-surface rounded-xl border border-line p-8 text-center">
                  <p className="font-bold text-ink">Sin acceso</p>
                  <p className="text-sm text-ink-muted mt-1">
                    La caja es para vendedores y administradores.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('kitchen')}
                    className="mt-4 px-4 py-2 bg-action text-white rounded-lg text-sm font-medium"
                  >
                    Ir a Cocina
                  </button>
                </div>
              </div>
            ) : (
            <CashierDashboard
              orders={orders}
              onCancelOrder={handleStatusChange}
              onOrdersChanged={() => {
                void fetchOrders();
                void fetchZones();
              }}
            />
            )
          ) : activeSection === 'reservations' ? (
            !accessLoaded || !reservationsModule.loaded ? (
              <div className="p-6 text-center text-ink-muted">Cargando...</div>
            ) : isKitchen ? (
              <div className="p-6 max-w-md mx-auto">
                <div className="bg-surface rounded-xl border border-line p-8 text-center">
                  <p className="font-bold text-ink">Sin acceso</p>
                  <p className="text-sm text-ink-muted mt-1">
                    Las reservas son para vendedores y administradores.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('kitchen')}
                    className="mt-4 px-4 py-2 bg-action text-white rounded-lg text-sm font-medium"
                  >
                    Ir a Cocina
                  </button>
                </div>
              </div>
            ) : !reservationsModule.enabled ? (
              <div className="p-6 max-w-md mx-auto">
                <div className="bg-surface rounded-xl border border-line p-8 text-center">
                  <p className="font-bold text-ink">Módulo desactivado</p>
                  <p className="text-sm text-ink-muted mt-1">
                    Un administrador puede activarlo desde Configuración → Reservas.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('kitchen')}
                    className="mt-4 px-4 py-2 bg-action text-white rounded-lg text-sm font-medium"
                  >
                    Ir a Cocina
                  </button>
                </div>
              </div>
            ) : (
              <ReservationsPanel />
            )
          ) : !accessLoaded ? (
            <div className="p-6 text-center text-ink-muted">Cargando...</div>
          ) : isKitchen ? (
            <div className="p-6 max-w-md mx-auto">
              <div className="bg-surface rounded-xl border border-line p-8 text-center">
                <p className="font-bold text-ink">Sin acceso</p>
                <p className="text-sm text-ink-muted mt-1">
                  El salón es para vendedores y administradores.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveSection('kitchen')}
                  className="mt-4 px-4 py-2 bg-action text-white rounded-lg text-sm font-medium"
                >
                  Ir a Cocina
                </button>
              </div>
            </div>
          ) : activeDiningTab === 'orders' ? (
            <DiningRoom
              orders={orders}
              initialZone={diningSeed?.zone}
              initialTable={diningSeed?.tableNumber}
              onOrdersChanged={(created) => {
                if (created) {
                  setOrders((previous) =>
                    previous.some((order) => order.id === created.id)
                      ? previous
                      : [created, ...previous],
                  );
                }
                void fetchOrders();
                void fetchZones();
              }}
            />
          ) : (
            <TableManagement
              zone={activeDiningTab}
              zoneName={zones.find(z => z.slug === activeDiningTab)?.name}
              orders={orders}
              onStartOrder={handleStartOrder}
              onOpenCashier={handleOpenCashier}
            />
          )}
        </div>
      </main>

      {hydrated && <NotificationManager orders={orders} />}
      <PreferencesDialog
        open={preferencesOpen}
        onClose={() => setPreferencesOpen(false)}
      />
    </div>
  );
}
