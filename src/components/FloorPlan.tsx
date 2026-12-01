'use client';

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import QRCode from 'qrcode';
import { Table, ZoneType, TableStatus, STATUS_CONFIG, SHAPE_CONFIG } from '@/types/table';
import type { Order } from '@/types/order';
import { useAccess } from '@/hooks/use-access';
import { useNow } from '@/hooks/use-now';
import { TableCardPreview } from './TableCardPreview';
import { ConfirmDialog } from './ConfirmDialog';
import { buildTableMenuUrl, buildTableCardPNG, downloadDataUrl, tableCardsPrintSheetHtml, openPrintWindow } from '@/lib/table-card';
import { getMinutesSince } from '@/lib/kitchen';
import { getOpenTableAccounts } from '@/lib/dining';
import { Plus, X, Hash, MapPin, Loader2, AlertCircle, Users, Circle, Square, RectangleHorizontal, Trash2, Edit3, CheckCircle, CreditCard, Banknote, QrCode, ExternalLink, Printer, Download, Minus, PlusCircle, RefreshCw } from 'lucide-react';

type TableShape = 'circle' | 'square' | 'rectangle';

const SHAPES: TableShape[] = ['circle', 'square', 'rectangle'];

function ShapeIcon({ shape, className }: { shape: TableShape; className: string }) {
  if (shape === 'circle') return <Circle className={className} />;
  if (shape === 'square') return <Square className={className} />;
  return <RectangleHorizontal className={className} />;
}

interface TableFormModalProps {
  title: string;
  submitLabel: string;
  submitting: boolean;
  numberValue: string;
  onNumberChange: (v: string) => void;
  shape: TableShape;
  onShapeChange: (s: TableShape) => void;
  seats: number;
  onSeatsChange: (n: number) => void;
  zoneLabel: string;
  /* Números ya ocupados en el local (en edición excluye la mesa actual). */
  existingNumbers: number[];
  serverError: string | null;
  suggestedNumber: number | null;
  onSubmit: () => void;
  onClose: () => void;
}

/* Modal compartido para crear y editar mesas: validación en línea
   (número inválido o duplicado), siguiente número sugerido, stepper de
   capacidad y vista previa en vivo. Se envía con Enter. */
function TableFormModal({
  title,
  submitLabel,
  submitting,
  numberValue,
  onNumberChange,
  shape,
  onShapeChange,
  seats,
  onSeatsChange,
  zoneLabel,
  existingNumbers,
  serverError,
  suggestedNumber,
  onSubmit,
  onClose,
}: TableFormModalProps) {
  const parsed = parseInt(numberValue, 10);
  const invalid = !parsed || parsed <= 0;
  const duplicate = !invalid && existingNumbers.includes(parsed);
  const canSubmit = !invalid && !duplicate && !submitting;
  const showSuggestion =
    suggestedNumber !== null && !existingNumbers.includes(suggestedNumber) && (numberValue.trim() === '' || duplicate);

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl w-full max-w-md overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between p-4 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-800">{title}</h3>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg" aria-label="Cerrar"><X className="w-5 h-5" /></button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) onSubmit();
          }}
        >
          <div className="p-4 space-y-4">
            <div>
              <label htmlFor="table-number" className="block text-sm font-medium text-slate-600 mb-2">Número de Mesa</label>
              <div className="relative">
                <Hash className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input
                  id="table-number"
                  type="number"
                  min={1}
                  value={numberValue}
                  onChange={(e) => onNumberChange(e.target.value)}
                  placeholder="Ej: 1, 2, 3..."
                  className={`w-full pl-10 pr-4 py-2.5 border rounded-lg focus:outline-none focus:ring-2 ${
                    duplicate
                      ? 'border-rose-300 focus:ring-rose-200 focus:border-rose-400'
                      : 'border-slate-200 focus:ring-teal-600/20 focus:border-teal-600'
                  }`}
                  autoFocus
                />
              </div>
              {duplicate ? (
                <p className="text-sm text-rose-600 mt-1.5">Ya existe la mesa {parsed} en el local.</p>
              ) : showSuggestion ? (
                <button
                  type="button"
                  onClick={() => onNumberChange(String(suggestedNumber))}
                  className="text-sm text-teal-700 font-medium mt-1.5 hover:underline"
                >
                  Usar siguiente disponible: {suggestedNumber}
                </button>
              ) : null}
            </div>

            <div>
              <span className="block text-sm font-medium text-slate-600 mb-2">Forma</span>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de la mesa">
                {SHAPES.map((option) => {
                  const shapeConfig = SHAPE_CONFIG[option];
                  const selected = shape === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onShapeChange(option)}
                      className={`flex flex-col items-center gap-1 p-3 rounded-lg border-2 transition-all duration-150 ${
                        selected ? 'border-teal-500 bg-teal-50' : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <ShapeIcon shape={option} className="w-6 h-6 text-slate-600" />
                      <span className="text-xs font-medium text-slate-600">{shapeConfig.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="table-seats" className="block text-sm font-medium text-slate-600 mb-2">Capacidad (lugares)</label>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onSeatsChange(Math.max(2, seats - 1))}
                  disabled={seats <= 2}
                  aria-label="Quitar un lugar"
                  className="w-9 h-9 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  id="table-seats"
                  type="range"
                  min={2}
                  max={12}
                  value={seats}
                  onChange={(e) => onSeatsChange(parseInt(e.target.value, 10))}
                  className="flex-1"
                />
                <button
                  type="button"
                  onClick={() => onSeatsChange(Math.min(12, seats + 1))}
                  disabled={seats >= 12}
                  aria-label="Agregar un lugar"
                  className="w-9 h-9 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" />
                </button>
                <span className="w-8 text-center font-bold text-slate-700">{seats}</span>
              </div>
            </div>

            <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-100">
              <div
                aria-hidden="true"
                className={`flex items-center justify-center bg-teal-500 text-white font-bold shrink-0 ${
                  shape === 'circle' ? 'w-12 h-12 rounded-full text-base' : shape === 'square' ? 'w-12 h-12 rounded-lg text-base' : 'w-16 h-12 rounded-lg text-base'
                }`}
              >
                {invalid ? '–' : parsed}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-700 truncate">
                  {invalid ? 'Mesa sin número' : `Mesa ${parsed}`} · {SHAPE_CONFIG[shape].label}
                </p>
                <p className="text-xs text-slate-500 flex items-center gap-1">
                  <MapPin className="w-3 h-3" />
                  {zoneLabel} · {seats} lugares
                </p>
              </div>
            </div>

            {serverError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2 text-rose-700 text-sm">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <p>{serverError}</p>
              </div>
            )}
          </div>

          <div className="flex gap-3 p-4 bg-slate-50">
            <button type="button" onClick={onClose} className="flex-1 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-lg font-medium hover:bg-slate-100">Cancelar</button>
            <button type="submit" disabled={!canSubmit} className="flex-1 py-2.5 bg-teal-600 text-white rounded-lg font-medium hover:bg-teal-700 disabled:opacity-50">
              {submitting ? 'Guardando...' : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface FloorPlanProps {
  zone: ZoneType;
  zoneName?: string;
  orders?: Order[];
  onStartOrder?: (zone: ZoneType, tableNumber: number) => void;
  onOpenCashier?: () => void;
}

export function FloorPlan({
  zone,
  zoneName,
  orders = [],
  onStartOrder,
  onOpenCashier,
}: FloorPlanProps) {
  const displayName = zoneName || zone;
  const { isAdmin } = useAccess();
  const now = useNow(60000);
  const [tables, setTables] = useState<Table[]>([]);
  const [allTableNumbers, setAllTableNumbers] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currencySymbol, setCurrencySymbol] = useState('$');
  const [busyTableId, setBusyTableId] = useState<string | null>(null);
  const tablesRequestRef = useRef(0);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingTable, setEditingTable] = useState<Table | null>(null);
  const [newTableNumber, setNewTableNumber] = useState('');
  const [newTableShape, setNewTableShape] = useState<'circle' | 'square' | 'rectangle'>('circle');
  const [newTableSeats, setNewTableSeats] = useState(4);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [qrTable, setQrTable] = useState<Table | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [brandingName, setBrandingName] = useState('');
  const [brandingLogo, setBrandingLogo] = useState<string | null>(null);
  const [restaurantId, setRestaurantId] = useState('');
  const [publicBaseUrl, setPublicBaseUrl] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setRestaurantId(data.restaurantId ?? '');
        if (typeof data.publicBaseUrl === 'string' && data.publicBaseUrl.trim()) {
          setPublicBaseUrl(data.publicBaseUrl.trim().replace(/\/+$/, ''));
        }
        setBrandingName(data.branding?.name ?? '');
        setBrandingLogo(data.branding?.logoUrl ?? null);
        const symbol = data.branding?.currencySymbol;
        if (typeof symbol === 'string' && symbol.trim()) setCurrencySymbol(symbol.trim());
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const publicOrigin =
    publicBaseUrl ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    (typeof window !== 'undefined' ? window.location.origin : '');

  const money = (value: number) =>
    `${currencySymbol}${(Number(value) || 0).toFixed(2)}`;

  /* Cuentas abiertas por mesa: el salón ve consumo, total y antigüedad sin
     entrar a Caja. Se calcula con los pedidos que ya llegan por SSE. */
  const openAccounts = useMemo(
    () => getOpenTableAccounts(orders, tables, zone),
    [orders, tables, zone],
  );

  const openAccountsTotal = useMemo(
    () =>
      Array.from(openAccounts.values()).reduce(
        (sum, account) => sum + account.total,
        0,
      ),
    [openAccounts],
  );

  const tableMenuUrl = (table: Table) => {
    if (!publicOrigin || !restaurantId || !table.publicToken) return '';
    return buildTableMenuUrl(
      publicOrigin,
      restaurantId,
      table.number,
      table.publicToken,
    );
  };

  /* QR del menú de la mesa: se imprime y se pega en la mesa. */
  const openQrModal = async (table: Table) => {
    setQrTable(table);
    setQrDataUrl('');
    const url = tableMenuUrl(table);
    if (!url) {
      setQrTable(null);
      setError('No se pudo firmar el QR de la mesa. Recargá la página.');
      return;
    }
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 260,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setQrDataUrl(dataUrl);
    } catch (err) {
      console.error('Failed to generate QR:', err);
      setQrTable(null);
      setError('No se pudo generar el QR. Reintentá.');
    }
  };

  const printQr = () => {
    if (!qrTable || !qrDataUrl) return;
    openPrintWindow(
      tableCardsPrintSheetHtml(
        [{ qrDataUrl, zoneName: displayName, tableNumber: qrTable.number }],
        { restaurantName: brandingName, logoUrl: brandingLogo },
      ),
    );
  };

  const downloadQrCard = async () => {
    if (!qrTable || !qrDataUrl) return;
    try {
      const png = await buildTableCardPNG(
        { qrDataUrl, zoneName: displayName, tableNumber: qrTable.number },
        { restaurantName: brandingName, logoUrl: brandingLogo },
      );
      downloadDataUrl(png, `mesa-${qrTable.number}.png`);
    } catch (err) {
      console.error('Failed to generate card:', err);
    }
  };

  const fetchTables = useCallback(async () => {
    const requestId = ++tablesRequestRef.current;
    try {
      const res = await fetch(`/api/tables?zone=${encodeURIComponent(zone)}`);
      if (!res.ok) throw new Error('Error al cargar mesas');
      const data = await res.json();
      if (requestId !== tablesRequestRef.current) return;
      const next = data.tables || [];
      /* Evita re-renderizar el plan si no cambió nada. */
      setTables(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      setError(null);
    } catch (err) {
      if (requestId !== tablesRequestRef.current) return;
      console.error('Failed to fetch tables:', err);
      /* Un corte momentáneo no debe borrar las mesas ya cargadas. */
      setError('No se pudieron actualizar las mesas. Reintentá.');
    } finally {
      if (requestId === tablesRequestRef.current) setLoading(false);
    }
  }, [zone]);

  /* Números de todas las zonas: el número de mesa es único por local. */
  const fetchAllTableNumbers = useCallback(async () => {
    try {
      const res = await fetch('/api/tables');
      if (!res.ok) return;
      const data = await res.json();
      setAllTableNumbers(
        (data.tables ?? []).map((table: { number: number }) => Number(table.number)),
      );
    } catch {
      /* El servidor sigue validando la unicidad al guardar. */
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void fetchTables();
    void fetchAllTableNumbers();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') void fetchTables();
    }, 10000);
    return () => clearInterval(interval);
  }, [fetchTables, fetchAllTableNumbers]);

  const handleCreateTable = async () => {
    const number = parseInt(newTableNumber, 10);
    if (!number || number <= 0) {
      setFormError('Ingresá un número de mesa válido');
      return;
    }
    const numbers =
      allTableNumbers.length > 0
        ? allTableNumbers
        : tables.map((table) => table.number);
    if (numbers.includes(number)) {
      setFormError(`Ya existe la mesa ${number} en el local`);
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      const res = await fetch('/api/tables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ number, zone, shape: newTableShape, seats: newTableSeats, position: { x: 100, y: 100 } }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Error al crear mesa');
      }

      await fetchTables();
      void fetchAllTableNumbers();
      setShowCreateModal(false);
      setNewTableNumber('');
      setNewTableShape('circle');
      setNewTableSeats(4);
      setFormError(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al crear mesa');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateTable = async () => {
    if (!editingTable) return;

    const number = parseInt(newTableNumber, 10);
    if (!number || number <= 0) {
      setFormError('Ingresá un número de mesa válido');
      return;
    }
    const numbers =
      allTableNumbers.length > 0
        ? allTableNumbers
        : tables.map((table) => table.number);
    if (number !== editingTable.number && numbers.includes(number)) {
      setFormError(`Ya existe la mesa ${number} en el local`);
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      const res = await fetch(`/api/tables/${editingTable.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ number, shape: newTableShape, seats: newTableSeats }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Error al actualizar mesa');
      }

      await fetchTables();
      void fetchAllTableNumbers();
      setShowEditModal(false);
      setEditingTable(null);
      setNewTableNumber('');
      setFormError(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al actualizar mesa');
    } finally {
      setSubmitting(false);
    }
  };

  const [statusError, setStatusError] = useState<Record<string, string>>({});
  const [confirmTable, setConfirmTable] = useState<{
    kind: 'release' | 'delete';
    table: Table;
  } | null>(null);

  const handleStatusChange = async (id: string, status: TableStatus) => {
    if (busyTableId) return;
    setBusyTableId(id);
    setStatusError((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const res = await fetch(`/api/tables/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'Error al actualizar estado');
      }
      await fetchTables();
    } catch (err) {
      console.error('Failed to update status:', err);
      setStatusError((prev) => ({
        ...prev,
        [id]: err instanceof Error ? err.message : 'Error al actualizar estado',
      }));
    } finally {
      setBusyTableId(null);
    }
  };

  /* Liberar solo tiene sentido sin cuenta abierta: el backend lo bloquea
     (422) si hay pedidos por cobrar, y acá se muestra el motivo. */
  const handleFreeTable = (table: Table) => {
    setConfirmTable({ kind: 'release', table });
  };

  const handleConfirmTable = async () => {
    if (!confirmTable) return;
    const { kind, table } = confirmTable;
    setConfirmTable(null);

    if (kind === 'release') {
      await handleStatusChange(table.id, 'available');
      return;
    }

    setBusyTableId(table.id);
    try {
      const res = await fetch(`/api/tables/${table.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'No se pudo eliminar la mesa.');
      }
      await fetchTables();
      void fetchAllTableNumbers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la mesa.');
    } finally {
      setBusyTableId(null);
    }
  };

  const openCreateModal = () => {
    void fetchAllTableNumbers();
    const numbers =
      allTableNumbers.length > 0
        ? allTableNumbers
        : tables.map((table) => table.number);
    const next = numbers.length > 0 ? Math.max(...numbers) + 1 : 1;
    setNewTableNumber(String(next));
    setNewTableShape('circle');
    setNewTableSeats(4);
    setFormError(null);
    setShowCreateModal(true);
  };

  const openEditModal = (table: Table) => {
    void fetchAllTableNumbers();
    setEditingTable(table);
    setNewTableNumber(table.number.toString());
    setNewTableShape(table.shape);
    setNewTableSeats(table.seats);
    setFormError(null);
    setShowEditModal(true);
  };

  const closeTableModal = () => {
    setShowCreateModal(false);
    setShowEditModal(false);
    setEditingTable(null);
    setFormError(null);
  };

  /* Escape cierra el modal de mesa. */
  useEffect(() => {
    if (!showCreateModal && !showEditModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowCreateModal(false);
        setShowEditModal(false);
        setEditingTable(null);
        setFormError(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showCreateModal, showEditModal]);

  useEffect(() => {
    if (!qrTable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQrTable(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [qrTable]);

  /* Números ocupados y siguiente sugerido (único en todo el local). */
  const numbersInInstance =
    allTableNumbers.length > 0
      ? allTableNumbers
      : tables.map((table) => table.number);
  const createExistingNumbers = numbersInInstance;
  const suggestedNumber =
    numbersInInstance.length > 0 ? Math.max(...numbersInInstance) + 1 : 1;
  const editExistingNumbers = editingTable
    ? numbersInInstance.filter((number) => number !== editingTable.number)
    : [];

  const statusCounts = {
    available: tables.filter(
      (table) => !openAccounts.has(table.id) && table.status === 'available',
    ).length,
    occupied: tables.filter(
      (table) =>
        (openAccounts.has(table.id) && table.status === 'available') ||
        table.status === 'occupied',
    ).length,
    pending_payment: tables.filter((table) => table.status === 'pending_payment').length,
    paid: tables.filter((table) => table.status === 'paid').length,
  };

  const statusIcons = { available: CheckCircle, occupied: Users, pending_payment: CreditCard, paid: Banknote };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[600px]">
        <div className="text-center">
          <Loader2 className="w-8 h-8 text-slate-400 animate-spin mx-auto mb-3" />
          <p className="text-slate-500">Cargando mesas...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="border-b border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-800">
              <MapPin className="h-5 w-5 text-teal-600" aria-hidden="true" />
              {displayName}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {(Object.keys(STATUS_CONFIG) as TableStatus[]).map((status) => {
                const config = STATUS_CONFIG[status];
                const count = statusCounts[status];
                const StatusIcon = statusIcons[status];
                return (
                  <div
                    key={status}
                    className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium ${config.bgLight} ${config.color}`}
                    title={`${config.label}: ${count}`}
                    aria-label={`${config.label}: ${count}`}
                  >
                    <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{count}</span>
                  </div>
                );
              })}
            </div>
            {openAccounts.size > 0 && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">
                <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                {openAccounts.size} cuenta{openAccounts.size === 1 ? '' : 's'} ·{' '}
                {money(openAccountsTotal)}
              </div>
            )}
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={openCreateModal}
              className="flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 font-medium text-white shadow-lg shadow-teal-600/20 transition-all duration-150 hover:bg-teal-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nueva Mesa
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-4 mt-4 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"
        >
          <AlertCircle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <p className="flex-1">{error}</p>
          <button
            type="button"
            onClick={() => {
              setError(null);
              void fetchTables();
            }}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-rose-100"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Reintentar
          </button>
        </div>
      )}

      <div className="flex-1 overflow-auto p-4">
        {tables.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-slate-400">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-xl bg-slate-100">
              <Users className="h-8 w-8 text-slate-300" aria-hidden="true" />
            </div>
            <p className="text-base font-medium text-slate-600">
              No hay mesas en esta zona
            </p>
            <p className="mt-1 max-w-xs text-center text-sm text-slate-400">
              {isAdmin
                ? 'Creá la primera mesa con el botón Nueva Mesa.'
                : 'Pedile al administrador que configure las mesas.'}
            </p>
            {isAdmin && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-700"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nueva mesa
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {tables.map((table) => {
              const account = openAccounts.get(table.id);
              /* Si hay consumo pero el estado quedó viejo, mostramos ocupada. */
              const effectiveStatus: TableStatus =
                account && table.status === 'available' ? 'occupied' : table.status;
              const config = STATUS_CONFIG[effectiveStatus];
              const shapeConfig = SHAPE_CONFIG[table.shape];
              const busy = busyTableId === table.id;
              const accountMinutes = account
                ? getMinutesSince(account.oldestAt, now)
                : 0;
              const accountAge =
                accountMinutes < 1 ? 'recién' : `hace ${Math.floor(accountMinutes)} min`;

              return (
                <div
                  key={table.id}
                  className={`overflow-hidden rounded-xl border bg-white transition-colors ${
                    account
                      ? 'border-amber-200'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className={`${config.bgColor} p-4`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-11 w-11 items-center justify-center bg-white/20 ${
                            table.shape === 'circle' ? 'rounded-full' : 'rounded-lg'
                          }`}
                        >
                          <span className="text-lg font-bold text-white">
                            {table.number}
                          </span>
                        </div>
                        <div>
                          <p className="font-bold text-white">Mesa {table.number}</p>
                          <p className="text-sm text-white/80">{shapeConfig.label}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openQrModal(table)}
                          title="Ver QR de la mesa"
                          aria-label={`Ver QR de la mesa ${table.number}`}
                          className="rounded-lg p-2 text-white/80 hover:bg-white/20 hover:text-white"
                        >
                          <QrCode className="h-4 w-4" aria-hidden="true" />
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(table)}
                              title="Editar mesa"
                              aria-label={`Editar mesa ${table.number}`}
                              disabled={busy}
                              className="rounded-lg p-2 text-white/80 hover:bg-white/20 hover:text-white disabled:opacity-50"
                            >
                              <Edit3 className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmTable({ kind: 'delete', table })}
                              title="Eliminar mesa"
                              aria-label={`Eliminar mesa ${table.number}`}
                              disabled={busy}
                              className="rounded-lg p-2 text-white/80 hover:bg-white/20 hover:text-white disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="p-4">
                    <div className="mb-3 flex items-center gap-4 text-sm text-slate-600">
                      <div className="flex items-center gap-1">
                        <Users className="h-4 w-4" aria-hidden="true" />
                        <span>{table.seats} lugares</span>
                      </div>
                      <div className="flex items-center gap-1">
                        {table.shape === 'circle' && <Circle className="h-4 w-4" aria-hidden="true" />}
                        {table.shape === 'square' && <Square className="h-4 w-4" aria-hidden="true" />}
                        {table.shape === 'rectangle' && <RectangleHorizontal className="h-4 w-4" aria-hidden="true" />}
                        <span>{shapeConfig.label}</span>
                      </div>
                    </div>

                    <div className="mb-3 flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${config.bgLight} ${config.color}`}
                      >
                        {config.label}
                      </span>
                    </div>

                    {account ? (
                      <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                        <div className="flex items-center justify-between gap-2 text-sm font-bold text-amber-900">
                          <span>Cuenta abierta</span>
                          <span>{money(account.total)}</span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-amber-700">
                          {account.count} pedido{account.count === 1 ? '' : 's'} ·{' '}
                          {accountAge}
                        </p>
                      </div>
                    ) : (
                      table.status !== 'available' && (
                        <p className="mb-3 text-[11px] text-slate-400">
                          Sin cuenta abierta.
                        </p>
                      )
                    )}

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => onStartOrder?.(zone, table.number)}
                        disabled={!onStartOrder || busy}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-sm font-medium text-white transition-all duration-150 hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                      >
                        <PlusCircle className="h-4 w-4" aria-hidden="true" />
                        {account ? 'Agregar pedido' : 'Tomar pedido'}
                      </button>
                      {account && onOpenCashier && (
                        <button
                          type="button"
                          onClick={onOpenCashier}
                          title="Ir a Caja para cobrar"
                          aria-label={`Ir a Caja para cobrar la mesa ${table.number}`}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
                        >
                          <Banknote className="h-4 w-4" aria-hidden="true" />
                          <span className="hidden sm:inline">Caja</span>
                        </button>
                      )}
                      {!account && table.status !== 'available' && (
                        <button
                          type="button"
                          onClick={() => handleFreeTable(table)}
                          disabled={busy}
                          aria-label={`Liberar mesa ${table.number}`}
                          title="Liberar mesa"
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50"
                        >
                          {busy ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <X className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span className="hidden sm:inline">Liberar</span>
                        </button>
                      )}
                    </div>

                    {statusError[table.id] && (
                      <p className="mt-2 text-xs text-rose-600">{statusError[table.id]}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {confirmTable && (
        <ConfirmDialog
          open
          title={
            confirmTable.kind === 'delete'
              ? `Eliminar mesa ${confirmTable.table.number}`
              : `Liberar mesa ${confirmTable.table.number}`
          }
          message={
            confirmTable.kind === 'delete'
              ? 'Se elimina la mesa y su QR. Si tiene una cuenta abierta, el sistema no lo va a permitir.'
              : 'La mesa quedará disponible. Si tiene una cuenta abierta, el sistema no lo va a permitir.'
          }
          confirmLabel={
            confirmTable.kind === 'delete' ? 'Eliminar mesa' : 'Liberar mesa'
          }
          cancelLabel="Volver"
          danger={confirmTable.kind === 'delete'}
          onCancel={() => setConfirmTable(null)}
          onConfirm={() => void handleConfirmTable()}
        />
      )}

      {showCreateModal && (
        <TableFormModal
          title={`Nueva Mesa · ${displayName}`}
          submitLabel="Crear Mesa"
          submitting={submitting}
          numberValue={newTableNumber}
          onNumberChange={setNewTableNumber}
          shape={newTableShape}
          onShapeChange={setNewTableShape}
          seats={newTableSeats}
          onSeatsChange={setNewTableSeats}
          zoneLabel={displayName}
          existingNumbers={createExistingNumbers}
          serverError={formError}
          suggestedNumber={suggestedNumber}
          onSubmit={handleCreateTable}
          onClose={closeTableModal}
        />
      )}

      {showEditModal && editingTable && (
        <TableFormModal
          title={`Editar Mesa ${editingTable.number}`}
          submitLabel="Guardar"
          submitting={submitting}
          numberValue={newTableNumber}
          onNumberChange={setNewTableNumber}
          shape={newTableShape}
          onShapeChange={setNewTableShape}
          seats={newTableSeats}
          onSeatsChange={setNewTableSeats}
          zoneLabel={displayName}
          existingNumbers={editExistingNumbers}
          serverError={formError}
          suggestedNumber={null}
          onSubmit={handleUpdateTable}
          onClose={closeTableModal}
        />
      )}

      {qrTable && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-4 border-b border-slate-100 sticky top-0 bg-white">
              <div>
                <p className="font-bold text-slate-800">{displayName} · Mesa {qrTable.number}</p>
                <p className="text-xs text-slate-500">Tarjeta lista para plastificar</p>
              </div>
              <button onClick={() => setQrTable(null)} className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 flex flex-col items-center gap-3">
              {qrDataUrl ? (
                <TableCardPreview
                  restaurantName={brandingName}
                  logoUrl={brandingLogo}
                  qrDataUrl={qrDataUrl}
                  zoneName={displayName}
                  tableNumber={qrTable.number}
                />
              ) : (
                <Loader2 className="w-10 h-10 animate-spin text-slate-300" />
              )}
              <p className="text-xs text-slate-400 text-center break-all">{tableMenuUrl(qrTable)}</p>
              <div className="flex gap-2 w-full mt-1">
                <button
                  type="button"
                  onClick={() =>
                    window.open(tableMenuUrl(qrTable), '_blank', 'noopener,noreferrer')
                  }
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-lg text-sm font-medium hover:bg-slate-100"
                >
                  <ExternalLink className="w-4 h-4" />
                  Abrir
                </button>
                <button
                  type="button"
                  onClick={downloadQrCard}
                  disabled={!qrDataUrl}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-lg text-sm font-medium hover:bg-slate-100 disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  PNG
                </button>
                <button
                  type="button"
                  onClick={printQr}
                  disabled={!qrDataUrl}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-teal-600 text-white rounded-lg text-sm font-medium hover:bg-teal-700 disabled:opacity-50"
                >
                  <Printer className="w-4 h-4" />
                  Imprimir
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}