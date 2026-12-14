'use client';

import { useState, useEffect } from 'react';
import { useSession, signOut } from '@/lib/auth-client';
import { useAccess } from '@/hooks/use-access';
import { Zone } from '@/types/table';
import { 
  ChefHat, 
  UtensilsCrossed, 
  LogOut, 
  User, 
  ChevronDown, 
  ChevronRight,
  MapPin,
  Flame,
  CheckCircle,
  XCircle,
  LayoutGrid,
  Inbox,
  Menu,
  X,
  Settings, Banknote,
  BarChart3,
  Loader2,
  SlidersHorizontal,
  CalendarDays
} from 'lucide-react';
import { KITCHEN_TABS, type KitchenTab } from '@/lib/kitchen';
import { useInstanceBranding } from '@/hooks/use-instance-branding';
import { useReservationsEnabled } from '@/hooks/use-reservations-enabled';
import { useMediaQuery } from '@/hooks/use-media-query';
import { PREFERENCES_STORAGE_KEY } from '@/lib/user-preferences';

export type SidebarSection = 'kitchen' | 'dining' | 'cashier' | 'reservations' | 'stats' | 'settings';
export type { KitchenTab } from '@/lib/kitchen';
export type DiningTab = string;

interface SidebarProps {
  activeSection: SidebarSection;
  onSectionChange: (section: SidebarSection) => void;
  activeKitchenTab: KitchenTab;
  onKitchenTabChange: (tab: KitchenTab) => void;
  activeDiningTab: DiningTab;
  onDiningTabChange: (tab: DiningTab) => void;
  activeOrdersCount: number;
  receivedCount: number;
  processingCount: number;
  finishedCount: number;
  canceledCount: number;
  onOpenPreferences: () => void;
  /* Zonas resueltas por el panel: evita un polling propio del sidebar. */
  zones?: Zone[];
}

const KITCHEN_TAB_ICONS: Record<KitchenTab, typeof ChefHat> = {
  active: LayoutGrid,
  received: Inbox,
  processing: Flame,
  finished: CheckCircle,
  canceled: XCircle,
};

interface SidebarContentProps {
  session: { user?: { name?: string | null; email?: string | null } } | null;
  activeSection: SidebarSection;
  onSectionChange: (section: SidebarSection) => void;
  activeKitchenTab: KitchenTab;
  onKitchenTabChange: (tab: KitchenTab) => void;
  activeDiningTab: DiningTab;
  onDiningTabChange: (tab: DiningTab) => void;
  activeOrdersCount: number;
  receivedCount: number;
  processingCount: number;
  finishedCount: number;
  canceledCount: number;
  kitchenExpanded: boolean;
  setKitchenExpanded: (v: boolean) => void;
  diningExpanded: boolean;
  setDiningExpanded: (v: boolean) => void;
  onSignOut: () => void;
  onOpenPreferences: () => void;
  zones: Zone[];
  loadingZones: boolean;
  showStats: boolean;
  showSettings: boolean;
  /* Cocinero: solo ve Cocina (ni Salón ni Caja). */
  kitchenOnly: boolean;
  roleLabel: string;
}

function SidebarContent({
  session,
  activeSection,
  onSectionChange,
  activeKitchenTab,
  onKitchenTabChange,
  activeDiningTab,
  onDiningTabChange,
  activeOrdersCount,
  receivedCount,
  processingCount,
  finishedCount,
  canceledCount,
  kitchenExpanded,
  setKitchenExpanded,
  diningExpanded,
  setDiningExpanded,
  onSignOut,
  onOpenPreferences,
  zones,
  loadingZones,
  showStats,
  showSettings,
  kitchenOnly,
  roleLabel,
}: SidebarContentProps) {
  const counts = { active: activeOrdersCount, received: receivedCount, processing: processingCount, finished: finishedCount, canceled: canceledCount };
  const branding = useInstanceBranding();
  const brandName = branding.name || 'Restaurante';
  const initial = brandName.charAt(0).toUpperCase();
  const { enabled: reservationsEnabled } = useReservationsEnabled();

  return (
    <div className="flex flex-col h-full bg-surface">
      <div className="p-4 border-b border-line">
        <div className="flex items-center gap-3">
          {branding.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo del local (data URL o externo); next/image no aplica.
            <img
              src={branding.logoUrl}
              alt={brandName}
              className="h-11 w-11 shrink-0 rounded-xl border border-line bg-surface object-contain"
            />
          ) : (
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-lg font-black text-teal-700">
              {initial}
            </span>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold text-ink tracking-tight">{brandName}</h1>
            <p className="text-[10px] text-ink-muted uppercase tracking-widest font-medium">Gestión de pedidos</p>
          </div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-1">
        <button
          onClick={() => {
            onSectionChange('kitchen');
            setKitchenExpanded(true);
          }}
          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg transition-all duration-150 ${
            activeSection === 'kitchen' 
              ? 'bg-indigo-50 text-indigo-700' 
              : 'text-ink-soft hover:bg-canvas-deep hover:text-ink'
          }`}
        >
          <div className="flex items-center gap-3">
            <ChefHat className="w-5 h-5" />
            <span className="font-medium">Cocina</span>
          </div>
          <div className="flex items-center gap-2">
            {activeOrdersCount > 0 && (
              <span className="px-2 py-0.5 bg-indigo-100 text-indigo-700 text-[10px] font-bold rounded-full">
                {activeOrdersCount}
              </span>
            )}
            {kitchenExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </div>
        </button>
        
        {kitchenExpanded && (
          <div className="ml-3 pl-3 border-l border-line space-y-0.5">
            {KITCHEN_TABS.map((tab) => {
              const Icon = KITCHEN_TAB_ICONS[tab.id];
              const isActive = activeSection === 'kitchen' && activeKitchenTab === tab.id;
              const count = counts[tab.id];
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    onSectionChange('kitchen');
                    onKitchenTabChange(tab.id);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-all duration-150 ${
                    isActive 
                      ? 'bg-canvas-deep text-ink font-medium' 
                      : 'text-ink-muted hover:text-ink-soft hover:bg-canvas-deep'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4" />
                    <span>{tab.label}</span>
                  </div>
                  {count > 0 && (
                    <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full ${
                      isActive ? 'bg-indigo-100 text-indigo-700' : 'bg-line text-ink-muted'
                    }`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {!kitchenOnly && (
        <>
        <button
          onClick={() => {
            onSectionChange('dining');
            setDiningExpanded(true);
          }}
          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg transition-all duration-150 ${
            activeSection === 'dining' 
              ? 'bg-teal-50 text-teal-700' 
              : 'text-ink-soft hover:bg-canvas-deep hover:text-ink'
          }`}
        >
          <div className="flex items-center gap-3">
            <UtensilsCrossed className="w-5 h-5" />
            <span className="font-medium">Salón</span>
          </div>
          {diningExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
        
        {diningExpanded && (
          <div className="ml-3 pl-3 border-l border-line space-y-0.5">
            <button
              onClick={() => {
                onSectionChange('dining');
                onDiningTabChange('orders');
              }}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all duration-150 ${
                activeSection === 'dining' && activeDiningTab === 'orders'
                  ? 'bg-canvas-deep text-ink font-medium' 
                  : 'text-ink-muted hover:text-ink-soft hover:bg-canvas-deep'
              }`}
            >
              <UtensilsCrossed className="w-4 h-4" />
              <span>Nuevo Pedido</span>
            </button>
            
            {loadingZones ? (
              <div className="flex items-center gap-2 px-3 py-2 text-ink-muted">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span className="text-sm">Cargando...</span>
              </div>
            ) : zones.length === 0 ? (
              <div className="px-3 py-2 text-ink-muted text-sm">
                Sin zonas
              </div>
            ) : (
              zones.map((zone) => {
                const isActive = activeSection === 'dining' && activeDiningTab === zone.slug;
                return (
                  <button
                    key={zone.id}
                    onClick={() => {
                      onSectionChange('dining');
                      onDiningTabChange(zone.slug);
                    }}
                    className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all duration-150 ${
                      isActive 
                        ? 'bg-canvas-deep text-ink font-medium' 
                        : 'text-ink-muted hover:text-ink-soft hover:bg-canvas-deep'
                    }`}
                  >
                    <MapPin className="w-4 h-4" />
                    <span>{zone.name}</span>
                  </button>
                );
              })
            )}
          </div>
        )}

        <button onClick={() => onSectionChange('cashier')} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-150 ${activeSection === 'cashier' ? 'bg-emerald-50 text-emerald-700' : 'text-ink-soft hover:bg-canvas-deep'}`}>
          <Banknote className="w-5 h-5" /><span className="font-medium">Caja y mesas</span>
        </button>
        {reservationsEnabled && (
          <button onClick={() => onSectionChange('reservations')} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-150 ${activeSection === 'reservations' ? 'bg-sky-50 text-sky-700' : 'text-ink-soft hover:bg-canvas-deep'}`}>
            <CalendarDays className="w-5 h-5" /><span className="font-medium">Reservas</span>
          </button>
        )}
        </>
        )}

        {showStats && (
          <button onClick={() => onSectionChange('stats')} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-150 ${activeSection === 'stats' ? 'bg-violet-50 text-violet-700' : 'text-ink-soft hover:bg-canvas-deep'}`}>
            <BarChart3 className="w-5 h-5" /><span className="font-medium">Estadísticas</span>
          </button>
        )}

        {showSettings && (
        <button
          onClick={() => onSectionChange('settings')}
          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-150 ${
            activeSection === 'settings' 
              ? 'bg-canvas-deep text-ink' 
              : 'text-ink-soft hover:bg-canvas-deep hover:text-ink'
          }`}
        >
          <Settings className="w-5 h-5" />
          <span className="font-medium">Configuración</span>
        </button>
        )}
      </nav>

      <div className="p-3 border-t border-line">
        <div className="flex items-center justify-between gap-2 p-2 bg-canvas-deep rounded-lg">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-line flex items-center justify-center flex-shrink-0">
              <User className="w-4 h-4 text-ink-muted" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink-soft truncate">{session?.user?.name || 'Usuario'}</p>
              <p className="text-[10px] text-ink-muted truncate">{session?.user?.email}</p>
              <span className={`mt-1 inline-block px-1.5 py-0.5 text-[10px] font-bold rounded-full uppercase tracking-wide ${roleLabel === 'Administrador' ? 'bg-indigo-100 text-indigo-700' : roleLabel === 'Cocinero' ? 'bg-amber-100 text-amber-700' : 'bg-teal-100 text-teal-700'}`}>
                {roleLabel}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              onClick={onOpenPreferences}
              className="p-2 text-ink-muted hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
              aria-label="Preferencias"
              title="Preferencias"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
            <button
              onClick={onSignOut}
              className="p-2 text-ink-muted hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors"
              aria-label="Cerrar sesión"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Sidebar({
  activeSection,
  onSectionChange,
  activeKitchenTab,
  onKitchenTabChange,
  activeDiningTab,
  onDiningTabChange,
  activeOrdersCount,
  receivedCount,
  processingCount,
  finishedCount,
  canceledCount,
  onOpenPreferences,
  zones: zonesProp,
}: SidebarProps) {
  const { data: session } = useSession();
  const { isAdmin, isKitchen, role, loaded: accessLoaded } = useAccess();
  const { enabled: reservationsEnabled } = useReservationsEnabled();
  const [kitchenExpanded, setKitchenExpanded] = useState(true);
  const [diningExpanded, setDiningExpanded] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [zones, setZones] = useState<Zone[]>(zonesProp ?? []);
  const [loadingZones, setLoadingZones] = useState(zonesProp === undefined);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  /* En móvil el drawer cerrado sigue en el DOM: inert evita que el teclado
     o el lector de pantalla entren a controles invisibles. En escritorio la
     barra siempre está visible y no debe desactivarse. */
  const drawerInert = !isDesktop && !mobileOpen;

  useEffect(() => {
    /* Si el panel ya trae las zonas, el sidebar no consulta por su cuenta. */
    if (zonesProp !== undefined) {
      setZones(zonesProp);
      setLoadingZones(false);
      return;
    }

    /* Cocina no usa zonas: evitamos ese polling en tablets de cocina. */
    if (!accessLoaded) return;
    if (isKitchen) {
      setLoadingZones(false);
      return;
    }

    let active = true;
    const fetchZones = async () => {
      try {
        const res = await fetch('/api/zones');
        if (!active || !res.ok) return;
        const data = await res.json();
        const next = data.zones || [];
        /* Evita re-renderizar el sidebar en cada polling si no cambió nada. */
        setZones(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      } catch (error) {
        console.error('Failed to fetch zones:', error);
      } finally {
        if (active) setLoadingZones(false);
      }
    };
    fetchZones();
    const interval = setInterval(fetchZones, 30000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [zonesProp, accessLoaded, isKitchen]);

  const handleSignOut = async () => {
    try {
      await signOut();
    } catch (error) {
      console.error('Error signing out:', error);
    }
    /* La caché sólo acelera el primer pintado: no debe seguir al próximo
       trabajador que use la misma tablet. */
    try {
      window.localStorage.removeItem(PREFERENCES_STORAGE_KEY);
      document.documentElement.classList.remove('dark');
      document.documentElement.style.colorScheme = '';
    } catch {
      /* sin almacenamiento disponible */
    }
    window.location.href = '/sign-in';
  };

  const handleSectionChange = (section: SidebarSection) => {
    /* En móvil el drawer debe cerrarse al elegir una sección. */
    setMobileOpen(false);
    onSectionChange(section);
  };

  const mobileTabs: { id: SidebarSection | 'more'; label: string; icon: typeof ChefHat; active: boolean; activeClass: string; badge?: number }[] = [
    { id: 'kitchen', label: 'Cocina', icon: ChefHat, active: activeSection === 'kitchen', activeClass: 'text-indigo-700', badge: activeOrdersCount },
    ...(!isKitchen ? [
      { id: 'dining' as const, label: 'Salón', icon: UtensilsCrossed, active: activeSection === 'dining', activeClass: 'text-teal-700' },
      { id: 'cashier' as const, label: 'Caja', icon: Banknote, active: activeSection === 'cashier', activeClass: 'text-emerald-700' },
      ...(reservationsEnabled
        ? [{ id: 'reservations' as const, label: 'Reservas', icon: CalendarDays, active: activeSection === 'reservations', activeClass: 'text-sky-700' }]
        : []),
    ] : []),
  ];

  return (
    <>
      {/* Barra inferior móvil: al alcance del pulgar. "Más" abre el panel
          con pestañas de cocina, zonas, estadísticas y ajustes. */}
      <nav
        aria-label="Navegación principal"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-surface/95 backdrop-blur border-t border-line px-2 pt-1.5"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 6px)' }}
      >
        <div className="grid" style={{ gridTemplateColumns: `repeat(${mobileTabs.length + 1}, minmax(0, 1fr))` }}>
          {mobileTabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSectionChange(tab.id as SidebarSection)}
                aria-current={tab.active ? 'page' : undefined}
                className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl text-[10px] font-semibold transition-colors ${
                  tab.active ? tab.activeClass : 'text-ink-muted'
                }`}
              >
                <span className="relative">
                  <Icon className="w-6 h-6" />
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-4 h-4 px-1 rounded-full bg-indigo-600 text-white text-[9px] font-bold flex items-center justify-center">
                      {tab.badge}
                    </span>
                  )}
                </span>
                {tab.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Abrir menú completo"
            className="flex flex-col items-center gap-0.5 py-1.5 rounded-xl text-[10px] font-semibold text-ink-muted"
          >
            <Menu className="w-6 h-6" />
            Más
          </button>
        </div>
      </nav>

      {mobileOpen && (
        <div 
          className="lg:hidden fixed inset-0 bg-black/20 backdrop-blur-sm z-40"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside className={`
        fixed top-0 left-0 h-full w-64 bg-surface border-r border-line z-50 transform transition-transform duration-200
        lg:translate-x-0
        ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}
      `}
        inert={drawerInert}
        aria-hidden={drawerInert}
      >
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden absolute top-4 right-4 p-1.5 text-ink-muted hover:text-ink-soft rounded-lg hover:bg-canvas-deep"
          aria-label="Cerrar menú"
        >
          <X className="w-5 h-5" />
        </button>
        <SidebarContent
          session={session}
          activeSection={activeSection}
          onSectionChange={handleSectionChange}
          activeKitchenTab={activeKitchenTab}
          onKitchenTabChange={onKitchenTabChange}
          activeDiningTab={activeDiningTab}
          onDiningTabChange={onDiningTabChange}
          activeOrdersCount={activeOrdersCount}
          receivedCount={receivedCount}
          processingCount={processingCount}
          finishedCount={finishedCount}
          canceledCount={canceledCount}
          kitchenExpanded={kitchenExpanded}
          setKitchenExpanded={setKitchenExpanded}
          diningExpanded={diningExpanded}
          setDiningExpanded={setDiningExpanded}
          onSignOut={handleSignOut}
          onOpenPreferences={onOpenPreferences}
          zones={zones}
          loadingZones={loadingZones}
          showStats={isAdmin}
          showSettings={isAdmin}
          kitchenOnly={isKitchen}
          roleLabel={isAdmin ? 'Administrador' : role === 'kitchen' ? 'Cocinero' : 'Vendedor'}
        />
      </aside>
    </>
  );
}
