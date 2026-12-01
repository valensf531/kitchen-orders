'use client';

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Order, OrderItem } from '@/types/order';
import { Zone, ZoneType, TableStatus, STATUS_CONFIG } from '@/types/table';
import { Plus, Minus, Trash2, Send, User, UtensilsCrossed, MessageSquare, MapPin, AlertCircle, Loader2, EyeOff, Eye, SlidersHorizontal, X, ShoppingBag, Search, CheckCircle2 } from 'lucide-react';
import {
  cartLineId,
  getOptionUnitPrice,
  initialSelections,
  optionPriceWithSelections,
  summarizeModifiers,
  validateOptionSelections,
  type MenuOptionGroup,
  type MenuOptionSelections,
  type OrderItemModifier,
} from '@/lib/menu-options';
import { getOrderDisplayNumber } from '@/lib/order-number';
import { getOpenTableAccounts } from '@/lib/dining';
import { OptionGroupsPicker } from './OptionGroupsPicker';
import { ConfirmDialog } from './ConfirmDialog';

interface MenuItem {
  id: string;
  name: string;
  price: number;
  categoryId: string;
  available: boolean;
  orderable?: boolean;
  unavailableReason?: string;
  stock?: number | null;
  optionGroups?: MenuOptionGroup[];
}

interface MenuCategory {
  id: string;
  name: string;
  order: number;
}

interface CartItem extends OrderItem {
  lineId: string;
  price: number;
  selections: MenuOptionSelections;
  modifiers: OrderItemModifier[];
}

interface TableInfo {
  id: string;
  number: number;
  status: TableStatus;
}

interface DiningRoomProps {
  orders?: Order[];
  initialZone?: string;
  initialTable?: number;
  onOrdersChanged?: (created?: Order) => void;
}

const TABLE_STATUS_SHORT: Record<TableStatus, string> = {
  available: 'Libre',
  occupied: 'Ocupada',
  pending_payment: 'Cobrar',
  paid: 'Pagada',
};

function isOrderable(item: MenuItem): boolean {
  return item.orderable ?? item.available;
}

/* Búsqueda tolerante a tildes: "cafe" encuentra "Café". */
function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es');
}

export function DiningRoom({
  orders = [],
  initialZone,
  initialTable,
  onOrdersChanged,
}: DiningRoomProps) {
  const [zones, setZones] = useState<Zone[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [loadingZones, setLoadingZones] = useState(true);
  const [loadingMenu, setLoadingMenu] = useState(true);
  const [menuError, setMenuError] = useState('');
  const [tablesError, setTablesError] = useState('');
  const [tablesRefreshKey, setTablesRefreshKey] = useState(0);
  const [selectedZone, setSelectedZone] = useState<ZoneType>(initialZone ?? '');
  const [customerName, setCustomerName] = useState('');
  const [tableNumber, setTableNumber] = useState<number | undefined>(initialTable);
  const [orderMode, setOrderMode] = useState<'table' | 'counter'>('table');
  const [tablePickerOpen, setTablePickerOpen] = useState(!initialTable);
  const [cartOpen, setCartOpen] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [notes, setNotes] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [search, setSearch] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [loadingTables, setLoadingTables] = useState(false);
  const [stockToggling, setStockToggling] = useState<string | null>(null);
  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [customSelections, setCustomSelections] = useState<MenuOptionSelections>({});
  const [customQty, setCustomQty] = useState(1);
  const [customError, setCustomError] = useState('');
  const [clearCartOpen, setClearCartOpen] = useState(false);
  const [currencySymbol, setCurrencySymbol] = useState('$');
  const initialized = useRef(Boolean(initialZone));
  const submitInFlightRef = useRef(false);
  const money = (value: number) => `${currencySymbol}${(Number(value) || 0).toFixed(2)}`;

  useEffect(() => {
    const fetchZones = async () => {
      try {
        const res = await fetch('/api/zones');
        if (res.ok) {
          const data = await res.json();
          const loadedZones = data.zones || [];
          setZones(loadedZones);
          if (loadedZones.length > 0 && !initialized.current) {
            initialized.current = true;
            setSelectedZone(loadedZones[0].slug);
          }
        }
      } catch (error) {
        console.error('Failed to fetch zones:', error);
      } finally {
        setLoadingZones(false);
      }
    };
    fetchZones();
    fetch('/api/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const symbol = data?.branding?.currencySymbol;
        if (typeof symbol === 'string' && symbol.trim()) setCurrencySymbol(symbol.trim());
      })
      .catch(() => {});
  }, []);

  const loadMenu = useCallback(async (initial = false) => {
    try {
      const res = await fetch('/api/menu');
      if (!res.ok) {
        setMenuError('No se pudo cargar el menú. Reintentá.');
        return;
      }
      const data = await res.json();
      const nextCategories: MenuCategory[] = data.categories || [];
      setCategories(nextCategories);
      setMenuItems(data.items || []);
      setSelectedCategory((current) =>
        current && nextCategories.some((category) => category.id === current)
          ? current
          : nextCategories[0]?.id ?? '',
      );
      setMenuError('');
    } catch (error) {
      console.error('Failed to fetch menu:', error);
      setMenuError('No se pudo cargar el menú. Revisá la conexión.');
    } finally {
      if (initial) setLoadingMenu(false);
    }
  }, []);

  useEffect(() => {
    void loadMenu(true);
    /* Refresco silencioso: el stock cambia con los pedidos de otras pantallas. */
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') void loadMenu();
    }, 60000);
    return () => clearInterval(interval);
  }, [loadMenu]);

  useEffect(() => {
    if (!selectedZone) {
      setTables([]);
      setTablesError('');
      setLoadingTables(false);
      return;
    }

    let active = true;
    let requestId = 0;
    setLoadingTables(true);

    const loadTables = async () => {
      const currentRequest = ++requestId;
      try {
        const res = await fetch(`/api/tables?zone=${encodeURIComponent(selectedZone)}`);
        if (!res.ok || !active) return;
        const data = await res.json();
        if (currentRequest !== requestId) return;
        setTables(data.tables || []);
        setTablesError('');
      } catch (error) {
        console.error('Failed to fetch tables:', error);
        if (currentRequest === requestId) {
          setTablesError('No se pudieron cargar las mesas de la zona.');
        }
      } finally {
        if (active && currentRequest === requestId) setLoadingTables(false);
      }
    };

    void loadTables();
    /* Otra persona puede ocupar mesas mientras el mozo arma el pedido. */
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') void loadTables();
    }, 15000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [selectedZone, tablesRefreshKey]);

  /* Si la pantalla pasa a tamaño tablet, el carrito lateral reemplaza a la
     hoja inferior; cerrarla evita un scroll bloqueado invisible. */
  useEffect(() => {
    const query = window.matchMedia('(min-width: 768px)');
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setCartOpen(false);
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  /* Hoja inferior del carrito en celular: bloquea el scroll de fondo y se
     cierra con Escape, igual que cualquier modal del panel. */
  useEffect(() => {
    if (!cartOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCartOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [cartOpen]);

  useEffect(() => {
    if (!customizingItem) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCustomizingItem(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [customizingItem]);

  const availableTableNumbers = useMemo(
    () => tables.map((table) => table.number).sort((a, b) => a - b),
    [tables],
  );

  /* Cuentas abiertas por mesa: el selector muestra en qué mesas ya hay consumo. */
  const openAccountsByTableId = useMemo(
    () => getOpenTableAccounts(orders, tables, selectedZone),
    [orders, tables, selectedZone],
  );

  /* Cuenta abierta de la mesa elegida: el mozo ve qué hay antes de sumar. */
  const tableAccount = useMemo(() => {
    if (!tableNumber) return null;
    const currentTable = tables.find((table) => table.number === tableNumber);
    const matches = orders.filter((order) => {
      if (order.status === 'canceled' || order.paidAt) return false;
      if (currentTable && order.tableId === currentTable.id) return true;
      return order.tableNumber === tableNumber && (order.zone ?? '') === selectedZone;
    });
    if (matches.length === 0) return null;
    const items = new Map<string, { key: string; name: string; modifiers: string; quantity: number; total: number }>();
    for (const order of matches) {
      for (const item of order.items) {
        const modifiers = summarizeModifiers(item.modifiers);
        const key = `${item.name}::${modifiers}`;
        const entry = items.get(key) ?? { key, name: item.name, modifiers, quantity: 0, total: 0 };
        entry.quantity += item.quantity;
        entry.total += (Number(item.price) || 0) * item.quantity;
        items.set(key, entry);
      }
    }
    return {
      orders: matches.length,
      items: Array.from(items.values()),
      total: matches.reduce((sum, order) => sum + (Number(order.total) || 0), 0),
    };
  }, [orders, tableNumber, tables, selectedZone]);

  const availableCategories = useMemo(() => {
    const categoriesWithStock = new Set(
      menuItems.filter(isOrderable).map((item) => item.categoryId),
    );
    return categories.filter((category) => categoriesWithStock.has(category.id));
  }, [categories, menuItems]);

  /* Si la categoría elegida se queda sin stock, mostramos la primera con stock
     sin necesidad de un efecto que sincronice estado. */
  const effectiveCategory = useMemo(() => {
    if (availableCategories.some((category) => category.id === selectedCategory)) {
      return selectedCategory;
    }
    return availableCategories[0]?.id ?? '';
  }, [availableCategories, selectedCategory]);

  const categoryNameById = useMemo(
    () => new Map(categories.map((category) => [category.id, category.name] as const)),
    [categories],
  );

  const normalizedSearch = normalizeSearch(search.trim());
  const searchActive = normalizedSearch.length > 0;

  const searchMatches = useMemo(() => {
    if (!searchActive) return [];
    return menuItems.filter((item) =>
      normalizeSearch(item.name).includes(normalizedSearch),
    );
  }, [menuItems, normalizedSearch, searchActive]);

  const availableItems = useMemo(
    () =>
      menuItems.filter(
        (item) => isOrderable(item) && item.categoryId === effectiveCategory,
      ),
    [menuItems, effectiveCategory],
  );

  const soldOutItems = useMemo(
    () =>
      menuItems.filter(
        (item) => !isOrderable(item) && item.categoryId === effectiveCategory,
      ),
    [menuItems, effectiveCategory],
  );

  const searchAvailable = useMemo(
    () => searchMatches.filter(isOrderable),
    [searchMatches],
  );
  const searchSoldOut = useMemo(
    () => searchMatches.filter((item) => !isOrderable(item)),
    [searchMatches],
  );

  /* Marcar agotado / reponer directo desde la toma de pedidos. */
  const toggleStock = async (item: MenuItem, available: boolean) => {
    setStockToggling(item.id);
    setErrorMessage('');
    try {
      const res = await fetch(`/api/menu/items/${item.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ available }),
      });
      if (res.ok) {
        setMenuItems((prev) =>
          prev.map((entry) => {
            if (entry.id !== item.id) return entry;
            const wasPaused = entry.available === false || entry.unavailableReason === 'Pausado';
            return {
              ...entry,
              available,
              orderable: available ? (wasPaused ? true : entry.orderable) : false,
              unavailableReason: available
                ? wasPaused
                  ? undefined
                  : entry.unavailableReason
                : 'Pausado',
            };
          }),
        );
        if (!available) {
          /* Si estaba en el carrito, sale: ya no se puede pedir. */
          setCart((prev) => prev.filter((entry) => entry.menuItemId !== item.id));
        }
      } else {
        setErrorMessage('No se pudo cambiar el stock. Intentá de nuevo.');
      }
    } catch {
      setErrorMessage('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setStockToggling(null);
    }
  };

  const addToCart = (
    item: MenuItem,
    selections: MenuOptionSelections = {},
    quantity = 1,
  ): boolean => {
    const groups = item.optionGroups ?? [];
    const validation = validateOptionSelections(groups, selections);
    if (!validation.ok) {
      setCustomError(validation.error);
      return false;
    }
    const lineId = cartLineId(item.id, selections);
    const unitPrice = getOptionUnitPrice(item.price, groups, selections);
    setCart((prev) => {
      const existing = prev.find((entry) => entry.lineId === lineId);
      if (existing) {
        return prev.map((entry) =>
          entry.lineId === lineId
            ? { ...entry, quantity: entry.quantity + quantity }
            : entry,
        );
      }
      return [
        ...prev,
        {
          lineId,
          name: item.name,
          quantity,
          price: unitPrice,
          menuItemId: item.id,
          selections,
          modifiers: validation.modifiers,
        },
      ];
    });
    return true;
  };

  const startAdd = (item: MenuItem) => {
    if (!isOrderable(item)) return;
    const groups = item.optionGroups ?? [];
    if (groups.length === 0) {
      addToCart(item);
      return;
    }
    setCustomizingItem(item);
    setCustomSelections(initialSelections(groups));
    setCustomQty(1);
    setCustomError('');
  };

  const addCustomToCart = () => {
    if (!customizingItem) return;
    if (addToCart(customizingItem, customSelections, customQty)) {
      setCustomizingItem(null);
    }
  };

  const removeFromCart = (lineId: string) => {
    setCart((prev) => prev.filter((item) => item.lineId !== lineId));
  };

  const openClearCart = () => {
    /* La hoja y el diálogo no deben bloquear el scroll a la vez. */
    setCartOpen(false);
    setClearCartOpen(true);
  };

  const updateQuantity = (lineId: string, delta: number) => {
    setCart((prev) => {
      return prev
        .map((item) => {
          if (item.lineId !== lineId) return item;
          const newQuantity = item.quantity + delta;
          if (newQuantity <= 0) return null;
          return { ...item, quantity: newQuantity };
        })
        .filter(Boolean) as CartItem[];
    });
  };

  const getTotal = () => {
    return cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  };

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const selectedZoneName =
    zones.find((zone) => zone.slug === selectedZone)?.name || selectedZone;
  const selectedTableIsValid =
    orderMode === 'counter' ||
    (tableNumber !== undefined && availableTableNumbers.includes(tableNumber));
  const tableSummaryInvalid = !loadingTables && !selectedTableIsValid;
  const showTableSummary =
    orderMode === 'table' && tableNumber !== undefined && !tablePickerOpen;
  const canSubmit =
    !isSubmitting &&
    (orderMode === 'counter' || (!loadingTables && selectedTableIsValid));
  const submitLabel = isSubmitting
    ? 'Enviando...'
    : orderMode === 'counter'
      ? 'Enviar mostrador a Cocina'
      : loadingTables
        ? 'Cargando mesas...'
        : selectedTableIsValid
          ? 'Enviar a Cocina'
          : 'Elegí una mesa';

  const customUnitPrice = customizingItem
    ? optionPriceWithSelections(
        customizingItem.price,
        customizingItem.optionGroups ?? [],
        customSelections,
      )
    : 0;
  const customMaxQty =
    customizingItem?.stock == null
      ? 20
      : Math.max(1, Math.min(20, customizingItem.stock));

  const handleSubmit = async () => {
    if (cart.length === 0) return;

    const isCounter = orderMode === 'counter';

    if (!isCounter && loadingTables) {
      setErrorMessage('Esperando las mesas de la zona. Intentá de nuevo en un segundo.');
      return;
    }

    if (!isCounter && !tableNumber) {
      setErrorMessage('Elegí una mesa o cambiá a Mostrador.');
      return;
    }

    if (!isCounter && tableNumber && !availableTableNumbers.includes(tableNumber)) {
      const zoneName = zones.find(z => z.slug === selectedZone)?.name || selectedZone;
      setErrorMessage(`La mesa ${tableNumber} no existe en ${zoneName}`);
      return;
    }

    /* Doble toque / doble clic: el estado tarda un render en reflejarse. */
    if (submitInFlightRef.current) return;
    submitInFlightRef.current = true;
    setIsSubmitting(true);
    setErrorMessage('');
    setSuccessMessage('');
    
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName:
            customerName || (isCounter ? 'Mostrador' : undefined),
          tableNumber: isCounter ? undefined : tableNumber,
          items: cart.map(({ name, quantity, menuItemId, selections }) => ({
            name,
            quantity,
            id: menuItemId,
            menuItemId,
            options: selections,
          })),
          source: 'dining-room',
          notes: notes || undefined,
          zone: isCounter ? undefined : selectedZone,
        }),
      });

      if (res.ok) {
        const data = await res.json().catch(() => null);
        const createdOrder = data?.order as Order | undefined;
        const createdNumber = createdOrder
          ? getOrderDisplayNumber(createdOrder)
          : null;
        setSuccessMessage(
          createdNumber
            ? isCounter
              ? `Comanda #${createdNumber} de mostrador enviada a cocina.`
              : `Pedido #${createdNumber} enviado a cocina.`
            : isCounter
              ? 'Comanda de mostrador enviada a cocina.'
              : 'Pedido enviado a cocina exitosamente!',
        );
        setCustomerName('');
        setCart([]);
        setNotes('');
        setCartOpen(false);
        setTimeout(() => setSuccessMessage(''), 4000);
        /* La mesa se mantiene seleccionada para poder seguir agregando. */
        onOrdersChanged?.(createdOrder);
        /* Refresca mesas para que el salón refleje el estado actual. */
        if (!isCounter) {
          const tablesRes = await fetch(
            `/api/tables?zone=${encodeURIComponent(selectedZone)}`,
          );
          if (tablesRes.ok) {
            const tablesData = await tablesRes.json();
            setTables(tablesData.tables || []);
          }
        }
        /* Refresca stock y disponibilidad del menú tras descontar cantidades. */
        void loadMenu();
      } else {
        const data = await res.json().catch(() => null);
        setErrorMessage(data?.error || 'Error al enviar el pedido');
      }
    } catch (error) {
      console.error('Failed to submit order:', error);
      setErrorMessage('Error al enviar el pedido');
    } finally {
      submitInFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  const renderMenuItem = (item: MenuItem, showCategory = false) => (
    <div
      key={item.id}
      className="flex items-center gap-1 rounded-lg border border-transparent bg-slate-50 p-3 pr-2 transition-all duration-150 hover:border-indigo-200 hover:bg-indigo-50"
    >
      <button
        type="button"
        onClick={() => startAdd(item)}
        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm text-slate-700">{item.name}</span>
          {(showCategory ||
            (item.optionGroups?.length ?? 0) > 0 ||
            (item.stock !== null && item.stock !== undefined)) && (
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
              {showCategory && (
                <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-medium text-slate-500">
                  {categoryNameById.get(item.categoryId)}
                </span>
              )}
              {(item.optionGroups?.length ?? 0) > 0 && (
                <span className="inline-flex items-center gap-0.5">
                  <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                  {item.optionGroups?.length} opciones
                </span>
              )}
              {item.stock !== null && item.stock !== undefined && (
                <span>Stock: {item.stock}</span>
              )}
            </span>
          )}
        </span>
        <span className="shrink-0 text-sm font-semibold text-indigo-600">
          {money(item.price)}
        </span>
      </button>
      <button
        type="button"
        onClick={() => void toggleStock(item, false)}
        disabled={stockToggling === item.id}
        title="Marcar como agotado"
        aria-label={`Marcar ${item.name} como agotado`}
        className="shrink-0 rounded-lg p-2 text-slate-300 transition-colors hover:bg-rose-50 hover:text-rose-500 disabled:opacity-40"
      >
        <EyeOff className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );

  const renderSoldOutItem = (item: MenuItem) => (
    <button
      key={item.id}
      type="button"
      onClick={() => void toggleStock(item, true)}
      disabled={stockToggling === item.id}
      title="Volver a poner en stock"
      aria-label={`Reponer ${item.name}`}
      className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-100 disabled:opacity-40"
    >
      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
      {item.name}
      {item.unavailableReason ? ` · ${item.unavailableReason}` : ''}
    </button>
  );

  const renderCartHeader = (variant: 'desktop' | 'sheet') => (
    <div className="mb-4 flex items-start gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-700">
        <Send className="h-4 w-4 text-white" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <h2
          id={`order-cart-${variant}-title`}
          className="text-base font-bold text-slate-800"
        >
          Pedido actual
        </h2>
        <p className="truncate text-xs text-slate-400">
          {orderMode === 'counter'
            ? 'Mostrador · sin mesa'
            : tableNumber
              ? `Mesa ${tableNumber} · ${selectedZoneName}`
              : 'Elegí una mesa para enviar'}
        </p>
      </div>
      {cartCount > 0 && (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
          {cartCount}
        </span>
      )}
      {variant === 'sheet' && (
        <button
          type="button"
          onClick={() => setCartOpen(false)}
          aria-label="Cerrar pedido"
          autoFocus
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );

  const renderCartBody = (variant: 'desktop' | 'sheet') => (
    <>
      {tableAccount && tableNumber && orderMode === 'table' && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700">
            Cuenta abierta · Mesa {tableNumber}
            {tableAccount.orders > 1 ? ` · ${tableAccount.orders} pedidos` : ''}
          </p>
          <div className="mt-2 space-y-1">
            {tableAccount.items.map((item) => (
              <div key={item.key} className="flex justify-between gap-2 text-xs text-amber-900">
                <span className="min-w-0">
                  <span className="block truncate">{item.quantity}× {item.name}</span>
                  {item.modifiers && (
                    <span className="block truncate text-[10px] text-amber-700/70">
                      {item.modifiers}
                    </span>
                  )}
                </span>
                <span className="shrink-0 font-semibold">{money(item.total)}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between border-t border-amber-200 pt-2 text-sm font-bold text-amber-900">
            <span>Total actual</span>
            <span>{money(tableAccount.total)}</span>
          </div>
          <p className="mt-2 text-[10px] text-amber-700/80">
            Los platos nuevos se suman a esta cuenta al enviar.
          </p>
        </div>
      )}

      {cart.length === 0 ? (
        <div className="py-8 text-center text-sm text-slate-400">
          <UtensilsCrossed className="mx-auto mb-2 h-7 w-7 text-slate-300" aria-hidden="true" />
          <p className="font-medium text-slate-500">Todavía no agregaste platos.</p>
          <p className="mt-1 text-xs">Tocá un plato del menú para sumarlo.</p>
        </div>
      ) : (
        <>
          <div className="mb-3 space-y-2">
            {cart.map((item) => (
              <div
                key={item.lineId}
                className="flex items-center gap-2 rounded-lg bg-slate-50 p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-700">
                    {item.name}
                  </p>
                  {item.modifiers.length > 0 && (
                    <p className="truncate text-[11px] text-slate-400">
                      {summarizeModifiers(item.modifiers)}
                    </p>
                  )}
                  <p className="text-xs text-slate-400">
                    {money(item.price)} c/u
                    {item.quantity > 1 ? ` · ${money(item.price * item.quantity)}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateQuantity(item.lineId, -1)}
                    aria-label={`Quitar una unidad de ${item.name}`}
                    className="flex h-9 w-9 items-center justify-center rounded bg-slate-200 transition-colors hover:bg-slate-300 sm:h-8 sm:w-8"
                  >
                    <Minus className="h-3 w-3 text-slate-600" aria-hidden="true" />
                  </button>
                  <span className="w-7 text-center text-sm font-bold text-slate-800">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateQuantity(item.lineId, 1)}
                    aria-label={`Agregar una unidad de ${item.name}`}
                    className="flex h-9 w-9 items-center justify-center rounded bg-teal-600 text-white transition-colors hover:bg-teal-700 sm:h-8 sm:w-8"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.lineId)}
                    aria-label={`Quitar ${item.name} del pedido`}
                    className="ml-1 flex h-9 w-9 items-center justify-center rounded bg-rose-100 transition-colors hover:bg-rose-200 sm:h-8 sm:w-8"
                  >
                    <Trash2 className="h-3 w-3 text-rose-500" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={openClearCart}
            className="mb-3 text-xs font-semibold text-rose-500 transition-colors hover:text-rose-600"
          >
            Vaciar pedido
          </button>

          <div className="mb-3 border-t border-slate-200 pt-3">
            <label
              htmlFor={`order-customer-${variant}`}
              className="mb-1.5 block text-sm font-semibold text-slate-600"
            >
              Nombre del cliente{' '}
              <span className="font-normal text-slate-400">(opcional)</span>
            </label>
            <input
              id={`order-customer-${variant}`}
              name={`customerName-${variant}`}
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={
                orderMode === 'counter' ? 'Ej: Juan / Para llevar' : 'Ej: Juan García'
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-base text-slate-800 placeholder:text-slate-400 sm:text-sm"
            />
          </div>

          <div className="mb-3 border-t border-slate-200 pt-3">
            <div className="mb-2 flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <label
                htmlFor={`order-notes-${variant}`}
                className="text-sm font-semibold text-slate-600"
              >
                Notas especiales
              </label>
            </div>
            <textarea
              id={`order-notes-${variant}`}
              name={`notes-${variant}`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: Sin cebolla, término medio"
              rows={2}
              className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-base sm:text-sm"
            />
          </div>

          <div className="mb-4 flex items-center justify-between border-t border-slate-200 pt-3">
            <span className="font-semibold text-slate-600">Total</span>
            <span className="text-xl font-bold text-indigo-600">
              {money(getTotal())}
            </span>
          </div>

          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={!canSubmit}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 py-3 text-sm font-semibold text-white transition-all duration-150 hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            {submitLabel}
          </button>
          {orderMode === 'table' && !loadingTables && !selectedTableIsValid && (
            <p className="mt-2 text-center text-[11px] text-amber-600">
              {tableNumber
                ? 'La mesa seleccionada ya no existe en esta zona. Elegí otra.'
                : 'Seleccioná una mesa de la zona para enviar.'}
            </p>
          )}
        </>
      )}
    </>
  );

  return (
    <div className="p-4 sm:p-6 lg:pb-6">

      <div className="mx-auto max-w-[1600px] space-y-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-600">
                <User className="w-4 h-4 text-white" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-800">Datos del pedido</h2>
                <p className="text-xs text-slate-400">
                  Elegí mesa o mostrador y cargá los platos.
                </p>
              </div>
            </div>

            <div className="mb-4">
              <p className="mb-2 block text-sm font-semibold text-slate-600">
                Tipo de pedido
              </p>
              <div
                className="grid max-w-md grid-cols-2 gap-2"
                role="group"
                aria-label="Tipo de pedido"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (orderMode === 'table') return;
                    setOrderMode('table');
                    setTablePickerOpen(true);
                  }}
                  aria-pressed={orderMode === 'table'}
                  disabled={isSubmitting}
                  className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                    orderMode === 'table'
                      ? 'bg-teal-600 text-white shadow-lg shadow-teal-600/20'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                  En mesa
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOrderMode('counter');
                    setTableNumber(undefined);
                    setTablePickerOpen(false);
                  }}
                  aria-pressed={orderMode === 'counter'}
                  disabled={isSubmitting}
                  className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                    orderMode === 'counter'
                      ? 'bg-teal-600 text-white shadow-lg shadow-teal-600/20'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                  Mostrador
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-400">
                {orderMode === 'counter'
                  ? 'No requiere mesa ni QR. La comanda llega a Cocina y se cobra desde Caja.'
                  : 'Elegí una mesa para asociar la comanda y ver su cuenta abierta.'}
              </p>
            </div>

            {orderMode === 'table' && (
              <div className="mb-4">
                <label className="mb-2 block text-sm font-semibold text-slate-600">
                  Zona
                </label>
                {loadingZones ? (
                  <div className="flex items-center gap-2 rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Cargando zonas…
                  </div>
                ) : zones.length === 0 ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700">
                    No hay zonas configuradas. Creá una en Configuración o usá
                    Mostrador para probar.
                  </div>
                ) : (
                  <div
                    className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide"
                    role="group"
                    aria-label="Zonas"
                  >
                    {zones.map((zone) => (
                      <button
                        key={zone.id}
                        type="button"
                        aria-pressed={selectedZone === zone.slug}
                        onClick={() => {
                          setSelectedZone(zone.slug);
                          setTableNumber(undefined);
                          setTablePickerOpen(true);
                        }}
                        className={`flex shrink-0 items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all duration-150 ${
                          selectedZone === zone.slug
                            ? 'bg-teal-600 text-white shadow-lg shadow-teal-600/20'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        <MapPin className="h-4 w-4" aria-hidden="true" />
                        {zone.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {orderMode === 'table' ? (
              <div>
                <div
                  className={`mb-2 items-center justify-between gap-2 ${
                    showTableSummary ? 'hidden xl:flex' : 'flex'
                  }`}
                >
                  <label className="block text-sm font-semibold text-slate-600">
                    Mesa
                  </label>
                  <span className="text-xs text-slate-400">
                    {loadingTables
                      ? 'Actualizando…'
                      : `${tables.length} mesa${tables.length === 1 ? '' : 's'}`}
                  </span>
                </div>

                {showTableSummary && (
                  <div className="xl:hidden">
                    <div
                      className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
                        tableSummaryInvalid
                          ? 'border-rose-200 bg-rose-50'
                          : 'border-teal-200 bg-teal-50'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sm font-black text-white ${
                            tableSummaryInvalid ? 'bg-rose-500' : 'bg-teal-600'
                          }`}
                        >
                          {tableNumber}
                        </span>
                        <div className="min-w-0">
                          <p
                            className={`truncate text-sm font-bold ${
                              tableSummaryInvalid ? 'text-rose-800' : 'text-teal-900'
                            }`}
                          >
                            Mesa {tableNumber}
                          </p>
                          <p
                            className={`truncate text-[11px] ${
                              tableSummaryInvalid ? 'text-rose-600' : 'text-teal-700'
                            }`}
                          >
                            {loadingTables
                              ? 'Verificando mesa…'
                              : tableSummaryInvalid
                                ? 'La mesa ya no está disponible'
                                : tableAccount
                                  ? `Cuenta abierta · ${money(tableAccount.total)}`
                                  : `${selectedZoneName} · Sin cuenta`}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTablePickerOpen(true)}
                        className={`min-h-10 shrink-0 rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold transition-colors ${
                          tableSummaryInvalid
                            ? 'border-rose-200 text-rose-700 hover:bg-rose-100'
                            : 'border-teal-200 text-teal-700 hover:bg-teal-100'
                        }`}
                      >
                        Cambiar
                      </button>
                    </div>
                  </div>
                )}

                <div className={showTableSummary ? 'hidden xl:block' : ''}>
                  {loadingTables ? (
                    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-4 text-sm text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Cargando mesas…
                    </div>
                  ) : tablesError && tables.length === 0 ? (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                      <p>{tablesError}</p>
                      <button
                        type="button"
                        onClick={() => setTablesRefreshKey((current) => current + 1)}
                        className="mt-2 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-rose-100"
                      >
                        Reintentar
                      </button>
                      <p className="mt-2 text-xs text-rose-500">
                        También podés usar Mostrador sin mesa.
                      </p>
                    </div>
                  ) : tables.length === 0 ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700">
                      No hay mesas en{' '}
                      {zones.find((zone) => zone.slug === selectedZone)?.name ||
                        'esta zona'}
                      . Podés crear mesas en Configuración o usar Mostrador.
                    </div>
                  ) : (
                    <>
                      <div
                        className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8"
                        role="group"
                        aria-label="Mesas de la zona"
                      >
                        {[...tables]
                          .sort((a, b) => a.number - b.number)
                          .map((table) => {
                            const account = openAccountsByTableId.get(table.id);
                            const selected = tableNumber === table.number;
                            const effectiveStatus: TableStatus =
                              account && table.status === 'available'
                                ? 'occupied'
                                : table.status;
                            const statusConfig = STATUS_CONFIG[effectiveStatus];

                            return (
                              <button
                                key={table.id}
                                type="button"
                                aria-pressed={selected}
                                aria-label={`Mesa ${table.number}, ${statusConfig.label}${
                                  account
                                    ? `, cuenta abierta de ${money(account.total)}`
                                    : ''
                                }`}
                                onClick={() => {
                                  setTableNumber(table.number);
                                  setTablePickerOpen(false);
                                }}
                                className={`relative flex min-h-[74px] flex-col items-center justify-center rounded-xl border-2 px-2 py-2 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 ${
                                  selected
                                    ? 'border-teal-600 bg-teal-50 shadow-sm'
                                    : account
                                      ? 'border-amber-200 bg-amber-50/40 hover:border-amber-300'
                                      : 'border-slate-200 bg-white hover:border-slate-300'
                                }`}
                              >
                                <span
                                  className={`absolute right-2 top-2 h-2 w-2 rounded-full ${statusConfig.bgColor}`}
                                  aria-hidden="true"
                                />
                                <span
                                  className={`text-lg font-black leading-none ${
                                    selected ? 'text-teal-700' : 'text-slate-800'
                                  }`}
                                >
                                  {table.number}
                                </span>
                                <span className="mt-1 max-w-full truncate text-center text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                  {account
                                    ? money(account.total)
                                    : TABLE_STATUS_SHORT[table.status]}
                                </span>
                              </button>
                            );
                          })}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
                        <span className="flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-teal-500" />
                          Disponible
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-amber-500" />
                          Ocupada
                        </span>
                        <span className="flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-rose-500" />
                          Por cobrar
                        </span>
                        {openAccountsByTableId.size > 0 && (
                          <span className="font-medium text-amber-600">
                            El monto indica una cuenta abierta
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-800">
                <p className="font-semibold">Pedido de mostrador</p>
                <p className="mt-0.5 text-teal-700">
                  Sin mesa ni QR. Se envía a Cocina y se cobra desde Caja.
                </p>
              </div>
            )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600">
                  <UtensilsCrossed className="h-4 w-4 text-white" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-800">Menú</h2>
                  <p className="text-xs text-slate-400">
                    Buscá un plato o navegá por categorías.
                  </p>
                </div>
              </div>
              {!loadingMenu && menuItems.length > 0 && (
                <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-500">
                  {menuItems.filter(isOrderable).length} disponibles
                </span>
              )}
            </div>

            {loadingMenu ? (
              <div className="py-8 text-center">
                <Loader2 className="mx-auto h-6 w-6 animate-spin text-slate-400" />
                <p className="mt-2 text-slate-500">Cargando menú...</p>
              </div>
            ) : menuError && menuItems.length === 0 ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                <p>{menuError}</p>
                <button
                  type="button"
                  onClick={() => {
                    setLoadingMenu(true);
                    setMenuError('');
                    void loadMenu(true);
                  }}
                  className="mt-2 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-rose-100"
                >
                  Reintentar
                </button>
              </div>
            ) : menuItems.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-slate-500">No hay items en el menú.</p>
                <p className="mt-1 text-sm text-slate-400">
                  Ve a Configuración para agregar productos.
                </p>
              </div>
            ) : (
              <>
                <div className="relative mb-3">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar plato o bebida..."
                    aria-label="Buscar en el menú"
                    className="w-full rounded-lg border border-slate-200 py-2.5 pl-9 pr-10 text-base text-slate-800 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 sm:text-sm"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      aria-label="Limpiar búsqueda"
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {searchActive ? (
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                      {searchMatches.length} resultado
                      {searchMatches.length === 1 ? '' : 's'} para “{search.trim()}”
                    </p>

                    {searchAvailable.length > 0 ? (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3">
                        {searchAvailable.map((item) => renderMenuItem(item, true))}
                      </div>
                    ) : (
                      searchSoldOut.length === 0 && (
                        <p className="py-8 text-center text-sm text-slate-400">
                          No encontramos platos disponibles con ese nombre.
                        </p>
                      )
                    )}

                    {searchSoldOut.length > 0 && (
                      <div className="mt-4">
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                          Sin stock ({searchSoldOut.length})
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {searchSoldOut.map(renderSoldOutItem)}
                        </div>
                      </div>
                    )}
                  </div>
                ) : availableCategories.length === 0 ? (
                  <div>
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700">
                      Todo el menú está agotado por ahora.
                    </div>
                    {menuItems.filter((item) => !isOrderable(item)).length > 0 && (
                      <div className="mt-4">
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                          Sin stock
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {menuItems
                            .filter((item) => !isOrderable(item))
                            .map(renderSoldOutItem)}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div
                      className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2 scrollbar-hide"
                      role="group"
                      aria-label="Categorías del menú"
                    >
                      {availableCategories.map((category) => (
                        <button
                          key={category.id}
                          type="button"
                          aria-pressed={effectiveCategory === category.id}
                          onClick={() => setSelectedCategory(category.id)}
                          className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-all duration-150 ${
                            effectiveCategory === category.id
                              ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/20'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {category.name}
                        </button>
                      ))}
                    </div>

                    {availableItems.length === 0 ? (
                      <p className="py-8 text-center text-sm text-slate-400">
                        Esta categoría no tiene platos disponibles.
                      </p>
                    ) : (
                      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3">
                        {availableItems.map((item) => renderMenuItem(item))}
                      </div>
                    )}

                    {soldOutItems.length > 0 && (
                      <div className="mt-4">
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                          Sin stock ({soldOutItems.length})
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {soldOutItems.map(renderSoldOutItem)}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>

                    <aside className="hidden self-start md:sticky md:top-20 md:block">
            <div
              id="order-cart"
              className="rounded-xl border border-slate-200 bg-white p-5 md:max-h-[calc(100dvh-10rem)] md:overflow-y-auto lg:max-h-[calc(100dvh-6rem)]"
            >
              {renderCartHeader('desktop')}
              {renderCartBody('desktop')}
            </div>
          </aside>
        </div>
      </div>

      {cart.length > 0 && <div className="h-36 md:hidden" aria-hidden="true" />}

      {(errorMessage || successMessage) && (
        <div
          role={errorMessage ? 'alert' : 'status'}
          className="toast-in fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom,0px)+9.5rem)] z-[60] md:inset-x-auto md:bottom-[calc(env(safe-area-inset-bottom,0px)+4.75rem)] md:left-auto md:max-w-sm lg:bottom-6"
        >
          {errorMessage ? (
            <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 shadow-2xl">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="flex-1 font-medium">{errorMessage}</p>
              <button
                type="button"
                onClick={() => setErrorMessage('')}
                aria-label="Cerrar error"
                className="rounded-lg p-1 transition-colors hover:bg-rose-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-800 shadow-2xl">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="flex-1 font-semibold">{successMessage}</p>
            </div>
          )}
        </div>
      )}

      {cart.length > 0 && (
        <div
          className="fixed inset-x-3 z-30 md:hidden"
          style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 4.75rem)' }}
        >
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-2xl"
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-white/15 px-1.5 text-xs font-bold">
                {cartCount}
              </span>
              <span className="min-w-0 text-left">
                <span className="block truncate text-[11px] font-medium text-white/60">
                  {orderMode === 'counter'
                    ? 'Mostrador'
                    : tableNumber
                      ? `Mesa ${tableNumber}`
                      : 'Sin mesa'}
                </span>
                <span className="block text-sm font-semibold">Revisar pedido</span>
              </span>
            </span>
            <span className="shrink-0 text-base font-bold">{money(getTotal())}</span>
          </button>
        </div>
      )}

      {cartOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-sm md:hidden"
          role="presentation"
          onClick={() => setCartOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-cart-sheet-title"
            className="sheet-in flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="shrink-0 border-b border-slate-100 px-4 pb-1 pt-2">
              <div className="mb-2 flex justify-center">
                <span className="h-1.5 w-10 rounded-full bg-slate-200" aria-hidden="true" />
              </div>
              {renderCartHeader('sheet')}
            </div>
            <div
              className="min-h-0 flex-1 overflow-y-auto p-4"
              style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)' }}
            >
              {renderCartBody('sheet')}
            </div>
          </div>
        </div>
      )}

      {clearCartOpen && (
        <ConfirmDialog
          open
          title="Vaciar pedido"
          message="Se quitan todos los platos cargados. La cuenta abierta de la mesa no se modifica."
          confirmLabel="Vaciar pedido"
          cancelLabel="Volver"
          danger
          onCancel={() => setClearCartOpen(false)}
          onConfirm={() => {
            setCart([]);
            setNotes('');
            setClearCartOpen(false);
            setCartOpen(false);
          }}
        />
      )}

      {customizingItem && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-sm sm:items-center sm:p-4"
          role="presentation"
          onClick={() => setCustomizingItem(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="custom-item-title"
            className="sheet-in max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:max-h-[90vh] sm:rounded-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex justify-center pt-2 sm:hidden">
              <span className="h-1.5 w-10 rounded-full bg-slate-200" aria-hidden="true" />
            </div>
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 p-4">
              <div className="min-w-0">
                <h3 id="custom-item-title" className="truncate font-bold text-slate-800">
                  {customizingItem.name}
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  {money(customUnitPrice)} por unidad
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                aria-label="Cerrar"
                autoFocus
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 p-4">
              <OptionGroupsPicker
                groups={customizingItem.optionGroups ?? []}
                selections={customSelections}
                onChange={(next) => {
                  setCustomSelections(next);
                  setCustomError('');
                }}
                currencySymbol={currencySymbol}
              />
              {customError && <p className="text-sm text-rose-600">{customError}</p>}

              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                <span className="text-sm font-semibold text-slate-600">Cantidad</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCustomQty((qty) => Math.max(1, qty - 1))}
                    aria-label="Quitar una unidad"
                    className="flex h-9 w-9 items-center justify-center rounded bg-slate-200 text-slate-600 hover:bg-slate-300"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-7 text-center font-bold text-slate-800">{customQty}</span>
                  <button
                    type="button"
                    onClick={() => setCustomQty((qty) => Math.min(customMaxQty, qty + 1))}
                    aria-label="Agregar una unidad"
                    className="flex h-9 w-9 items-center justify-center rounded bg-teal-600 text-white hover:bg-teal-700"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex gap-3 border-t border-slate-100 bg-slate-50 p-4 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] sm:pb-4">
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                className="flex-1 rounded-lg border border-slate-200 bg-white py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={addCustomToCart}
                className="flex-1 rounded-lg bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
              >
                Agregar {customQty} · {money(customQty * customUnitPrice)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
