'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Order } from '@/types/order';
import { getOrderDisplayNumber } from '@/lib/order-number';
import { getOrdersRemaining, PAYMENT_METHOD_LABELS } from '@/lib/payments';
import { ConfirmDialog } from './ConfirmDialog';
import { PaymentDialog, type PaymentDialogTarget } from './PaymentDialog';
import {
  Banknote,
  Clock3,
  LockKeyhole,
  Receipt,
  Table2,
  UnlockKeyhole,
} from 'lucide-react';

type TableInfo = { id: string; number: number; zone: string; status: string };

type CashSession = {
  id: string;
  status: 'open' | 'closed';
  openedByName: string | null;
  openedAt: string;
  openingAmount: number;
  closedByName: string | null;
  closedAt: string | null;
  closingAmount: number | null;
  expectedAmount: number | null;
  difference: number | null;
};

type CashSummary = {
  orders: number;
  total: number;
  refundTotal: number;
  netTotal: number;
  cashTotal: number;
  refundCashTotal: number;
  cardTotal: number;
  transferTotal: number;
  otherTotal: number;
  discountTotal: number;
  tipTotal: number;
};

type PaymentRecord = {
  id: string;
  method: string;
  grossAmount: number;
  discountAmount: number;
  tipAmount: number;
  totalCharged: number;
  orderId: string | null;
  tableNumber: number | null;
  tableZone: string | null;
  paidByName: string | null;
  createdAt: string;
  refundedAt: string | null;
  refundedByName: string | null;
  refundReason: string | null;
};

type PayTarget =
  | { kind: 'table'; table: TableInfo }
  | { kind: 'order'; order: Order };

const EMPTY_SUMMARY: CashSummary = {
  orders: 0,
  total: 0,
  refundTotal: 0,
  netTotal: 0,
  cashTotal: 0,
  refundCashTotal: 0,
  cardTotal: 0,
  transferTotal: 0,
  otherTotal: 0,
  discountTotal: 0,
  tipTotal: 0,
};

const timeFormat = new Intl.DateTimeFormat('es-AR', {
  hour: '2-digit',
  minute: '2-digit',
});

function zoneLabel(zone: string | undefined) {
  return (zone ?? '').replace(/_/g, ' ');
}

export function CashierDashboard({
  orders,
  onCancelOrder,
  onOrdersChanged,
}: {
  orders: Order[];
  onCancelOrder: (id: string, status: string, reason?: string) => Promise<unknown> | void;
  onOrdersChanged?: () => void;
}) {
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [payTarget, setPayTarget] = useState<PayTarget | null>(null);
  const [payNotice, setPayNotice] = useState('');
  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [pageError, setPageError] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('$');
  const [session, setSession] = useState<CashSession | null>(null);
  const [summary, setSummary] = useState<CashSummary>(EMPTY_SUMMARY);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [refundTarget, setRefundTarget] = useState<PaymentRecord | null>(null);
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundError, setRefundError] = useState('');
  const [cashModal, setCashModal] = useState<'open' | 'close' | null>(null);
  const [cashAmount, setCashAmount] = useState('');
  const [cashNotes, setCashNotes] = useState('');
  const [cashError, setCashError] = useState('');
  const [cashNotice, setCashNotice] = useState('');
  const [cashSubmitting, setCashSubmitting] = useState(false);

  const money = useCallback(
    (value: number) => `${currencySymbol}${Number(value).toFixed(2)}`,
    [currencySymbol],
  );

  const loadTables = useCallback(async () => {
    try {
      const response = await fetch('/api/tables');
      if (!response.ok) throw new Error('tables');
      const nextTables: TableInfo[] = ((await response.json()).tables || []).sort(
        (a: TableInfo, b: TableInfo) =>
          Number(a.number) - Number(b.number) || String(a.zone).localeCompare(String(b.zone)),
      );
      setTables((prev) =>
        JSON.stringify(prev) === JSON.stringify(nextTables) ? prev : nextTables,
      );
    } catch {
      setPageError('No se pudieron cargar las mesas.');
    }
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const response = await fetch('/api/cash-sessions');
      if (!response.ok) return;
      const data = await response.json();
      setSession(data.session ?? null);
      setSummary(data.summary ?? EMPTY_SUMMARY);
      setPayments(Array.isArray(data.payments) ? data.payments : []);
    } catch {
      setPageError('No se pudo cargar el estado de la caja.');
    }
  }, []);

  useEffect(() => {
    void loadTables();
    void loadSession();
    fetch('/api/settings')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        const symbol = data?.branding?.currencySymbol;
        if (typeof symbol === 'string' && symbol.trim()) setCurrencySymbol(symbol.trim());
      })
      .catch(() => {});
    const tablesInterval = setInterval(() => void loadTables(), 5000);
    const sessionInterval = setInterval(() => void loadSession(), 15000);
    return () => {
      clearInterval(tablesInterval);
      clearInterval(sessionInterval);
    };
  }, [loadTables, loadSession]);

  const activeOrders = useMemo(
    () => orders.filter((order) => order.status !== 'canceled' && !order.paidAt),
    [orders],
  );

  const { ordersByTableId, legacyOrdersByKey } = useMemo(() => {
    const byId = new Map<string, Order[]>();
    const legacy = new Map<string, Order[]>();
    for (const order of activeOrders) {
      if (order.tableId) {
        const list = byId.get(order.tableId) ?? [];
        list.push(order);
        byId.set(order.tableId, list);
        continue;
      }
      if (!order.tableNumber) continue;
      const key = `${order.zone || ''}:${order.tableNumber}`;
      const list = legacy.get(key) ?? [];
      list.push(order);
      legacy.set(key, list);
    }
    return { ordersByTableId: byId, legacyOrdersByKey: legacy };
  }, [activeOrders]);

  const ordersByTable = useMemo(() => {
    const map = new Map<string, Order[]>();
    for (const table of tables) {
      const byId = ordersByTableId.get(table.id) ?? [];
      const legacy =
        legacyOrdersByKey.get(`${table.zone}:${table.number}`) ??
        legacyOrdersByKey.get(`:${table.number}`) ??
        [];
      if (byId.length > 0 || legacy.length > 0) {
        map.set(table.id, [...byId, ...legacy]);
      }
    }
    return map;
  }, [legacyOrdersByKey, ordersByTableId, tables]);

  const tableOrders = useCallback(
    (table: TableInfo) => {
      const combined = ordersByTable.get(table.id);
      if (combined) return combined;
      /* La mesa pudo borrarse con el modal abierto: fallback por id/zona. */
      const byId = ordersByTableId.get(table.id) ?? [];
      const legacy =
        legacyOrdersByKey.get(`${table.zone}:${table.number}`) ??
        legacyOrdersByKey.get(`:${table.number}`) ??
        [];
      return [...byId, ...legacy];
    },
    [legacyOrdersByKey, ordersByTable, ordersByTableId],
  );

  const orphanOrders = useMemo(() => {
    const tableIds = new Set(tables.map((table) => table.id));
    const tableKeys = new Set(tables.map((table) => `${table.zone}:${table.number}`));
    const tableNumbers = new Set(tables.map((table) => String(table.number)));
    return activeOrders.filter((order) => {
      if (order.tableId) return !tableIds.has(order.tableId);
      if (!order.tableNumber) return true;
      return (
        !tableKeys.has(`${order.zone || ''}:${order.tableNumber}`) &&
        !tableNumbers.has(String(order.tableNumber))
      );
    });
  }, [activeOrders, tables]);

  const openTotal = useMemo(
    () => getOrdersRemaining(activeOrders),
    [activeOrders],
  );
  const expectedCash =
    (session?.openingAmount ?? 0) + summary.cashTotal - summary.refundCashTotal;
  const closingAmountNumber = Number(cashAmount.replace(',', '.'));
  const closingDifference = Number.isFinite(closingAmountNumber)
    ? Math.round((closingAmountNumber - expectedCash) * 100) / 100
    : 0;

  const paymentDialogTarget = useMemo<PaymentDialogTarget | null>(() => {
    if (!payTarget) return null;
    if (payTarget.kind === 'table') {
      return {
        kind: 'table',
        title: `Mesa ${payTarget.table.number}`,
        subtitle: `Salón: ${zoneLabel(payTarget.table.zone)}`,
        tableId: payTarget.table.id,
        orders: tableOrders(payTarget.table),
      };
    }
    const current = orders.find((order) => order.id === payTarget.order.id) ?? payTarget.order;
    return {
      kind: 'order',
      title: `Pedido #${getOrderDisplayNumber(current)}`,
      subtitle: current.tableNumber
        ? `Mesa ${current.tableNumber} · ${zoneLabel(current.zone)}`
        : current.customerName || 'Sin mesa',
      orderId: current.id,
      orders: current.status === 'canceled' || current.paidAt ? [] : [current],
    };
  }, [orders, payTarget, tableOrders]);

  const openPayment = (target: PayTarget) => {
    setPayNotice('');
    setPayTarget(target);
  };

  const handlePaymentCompleted = async (notice: string) => {
    setPayTarget(null);
    setPayNotice(notice);
    await Promise.all([loadTables(), loadSession()]);
    onOrdersChanged?.();
  };

  const openRefund = (payment: PaymentRecord) => {
    setRefundError('');
    setRefundTarget(payment);
  };

  const submitRefund = async (reason: string) => {
    if (!refundTarget || refundBusy) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setRefundError('Indicá el motivo de la devolución.');
      return;
    }
    setRefundBusy(true);
    setRefundError('');
    try {
      const response = await fetch(`/api/payments/${refundTarget.id}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: trimmed }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setRefundError(data?.error || 'No se pudo anular el pago.');
        return;
      }
      setRefundTarget(null);
      setPayNotice('Devolución registrada. La mesa quedó abierta para volver a cobrar.');
      await Promise.all([loadTables(), loadSession()]);
      onOrdersChanged?.();
    } catch {
      setRefundError('Error de red. Intentá de nuevo.');
    } finally {
      setRefundBusy(false);
    }
  };

  const handleCancelItem = async (order: Order, itemIndex: number, reason: string) => {
    const response = await fetch(`/api/orders/${order.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cancelItem: { index: itemIndex, reason } }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.error || 'No se pudo cancelar el ítem.');
    }
    await loadTables();
    onOrdersChanged?.();
  };

  const handleCancelOrder = (order: Order) => {
    setCancelTarget(order);
  };

  const confirmCancelOrder = async (reason: string) => {
    if (!cancelTarget) return;
    setCancelingId(cancelTarget.id);
    try {
      await onCancelOrder(cancelTarget.id, 'canceled', reason.trim() || undefined);
      await loadTables();
      onOrdersChanged?.();
      setPayTarget(null);
      setCancelTarget(null);
    } finally {
      setCancelingId(null);
    }
  };

  const openCashModal = (kind: 'open' | 'close') => {
    setCashError('');
    setCashNotes('');
    setCashNotice('');
    if (kind === 'open') {
      setCashAmount('0');
    } else {
      setCashAmount(expectedCash.toFixed(2));
    }
    setCashModal(kind);
  };

  const submitCash = async () => {
    if (!cashModal) return;
    if (!Number.isFinite(closingAmountNumber) || closingAmountNumber < 0) {
      setCashError('Ingresá un monto válido.');
      return;
    }
    setCashSubmitting(true);
    setCashError('');
    try {
      const response = await fetch('/api/cash-sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          cashModal === 'open'
            ? { action: 'open', openingAmount: closingAmountNumber }
            : {
                action: 'close',
                closingAmount: closingAmountNumber,
                notes: cashNotes || undefined,
              },
        ),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setCashError(data?.error || 'No se pudo actualizar la caja.');
        return;
      }
      setSession(data.session ?? null);
      setSummary(data.summary ?? EMPTY_SUMMARY);
      setCashModal(null);
      setCashNotice(cashModal === 'open' ? 'Caja abierta.' : 'Caja cerrada.');
      await loadSession();
    } catch {
      setCashError('Error de red. Intentá de nuevo.');
    } finally {
      setCashSubmitting(false);
    }
  };

  return (
    <div className="p-3 sm:p-6">
      <div className="mx-auto max-w-6xl min-w-0">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600">
            <Banknote className="text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold text-ink sm:text-2xl">
              Caja y mesas
            </h1>
            <p className="text-sm text-ink-muted">
              Revisá la cuenta, elegí el medio de pago y cobrá
            </p>
          </div>
        </div>

        {pageError && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {pageError}
          </div>
        )}
        {payNotice && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            <span>{payNotice}</span>
            <button
              type="button"
              onClick={() => setPayNotice('')}
              aria-label="Cerrar aviso"
              className="rounded-lg px-2 py-1 text-xs font-semibold hover:bg-emerald-100"
            >
              Cerrar
            </button>
          </div>
        )}
        {cashNotice && (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            {cashNotice}
          </div>
        )}

        <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border bg-surface p-4 sm:p-5">
            <Receipt className="mb-3 text-indigo-500" />
            <p className="text-sm text-ink-muted">Mesas configuradas</p>
            <p className="text-3xl font-black">{tables.length}</p>
          </div>
          <div className="rounded-2xl border bg-surface p-4 sm:p-5">
            <Clock3 className="mb-3 text-amber-500" />
            <p className="text-sm text-ink-muted">Cuenta pendiente</p>
            <p className="text-2xl font-black sm:text-3xl">{money(openTotal)}</p>
          </div>
          <div className="rounded-2xl border bg-surface p-4 sm:p-5">
            <Banknote className="mb-3 text-emerald-600" />
            <p className="text-sm text-ink-muted">Caja del turno</p>
            <p className="text-2xl font-black sm:text-3xl">{money(summary.total)}</p>
            <p className="mt-1 text-xs text-ink-muted">
              {summary.refundTotal > 0
                ? `Neto ${money(summary.netTotal)} · Devoluciones ${money(summary.refundTotal)}`
                : session
                  ? `Abierta por ${session.openedByName || '—'}`
                  : 'Cerrada'}
            </p>
          </div>
        </div>

        <div className="mb-6 rounded-2xl border bg-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-ink-muted">
                Turno de caja
              </p>
              {session ? (
                <p className="mt-1 text-sm text-ink-soft">
                  Apertura {money(session.openingAmount)} · Efectivo esperado{' '}
                  <strong>{money(expectedCash)}</strong> · Cobrado {money(summary.total)}
                  {summary.refundTotal > 0 && (
                    <> · Neto {money(summary.netTotal)}</>
                  )}
                </p>
              ) : (
                <p className="mt-1 text-sm text-ink-muted">
                  No hay una caja abierta. Se abre automáticamente al cobrar.
                </p>
              )}
            </div>
            {session ? (
              <button
                type="button"
                onClick={() => openCashModal('close')}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-100"
              >
                <LockKeyhole className="h-4 w-4" />
                Cerrar caja
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openCashModal('open')}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                <UnlockKeyhole className="h-4 w-4" />
                Abrir caja
              </button>
            )}
          </div>
          {session && (
            <>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-ink-muted sm:grid-cols-4">
                <span>Efectivo: {money(summary.cashTotal)}</span>
                <span>Tarjeta: {money(summary.cardTotal)}</span>
                <span>Transferencia: {money(summary.transferTotal)}</span>
                <span>Otros: {money(summary.otherTotal)}</span>
              </div>
              <p className="mt-2 text-xs text-ink-muted">
                Descuentos: {money(summary.discountTotal)} · Propinas:{' '}
                {money(summary.tipTotal)}
                {summary.refundTotal > 0 && (
                  <> · Devoluciones: {money(summary.refundTotal)}</>
                )}
              </p>
            </>
          )}
        </div>

        <section className="mb-6 rounded-2xl border bg-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">Movimientos del turno</h2>
              <p className="text-xs text-ink-muted">
                Cobros y devoluciones registrados en esta caja.
              </p>
            </div>
            <span className="rounded-full bg-canvas-deep px-2.5 py-1 text-xs font-semibold text-ink-muted">
              {payments.length}
            </span>
          </div>
          {payments.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-line px-3 py-4 text-center text-sm text-ink-muted">
              Todavía no hay cobros en este turno.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-line-soft">
              {payments.slice(0, 20).map((payment) => {
                const refunded = Boolean(payment.refundedAt);
                const title = payment.tableNumber
                  ? `Mesa ${payment.tableNumber}`
                  : payment.orderId
                    ? `Pedido ${payment.orderId}`
                    : 'Mostrador';
                return (
                  <li
                    key={payment.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                        <span className="tabular-nums text-ink-muted">
                          {timeFormat.format(new Date(payment.createdAt))}
                        </span>
                        <span>
                          {PAYMENT_METHOD_LABELS[
                            payment.method as keyof typeof PAYMENT_METHOD_LABELS
                          ] ?? 'Otro'}
                        </span>
                        <span className="truncate font-normal text-ink-muted">
                          · {title}
                        </span>
                        {refunded && (
                          <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            Anulado
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-ink-muted">
                        {payment.paidByName || '—'} · {money(payment.totalCharged)}
                        {refunded && payment.refundedByName
                          ? ` · devuelto por ${payment.refundedByName}`
                          : ''}
                        {refunded && payment.refundReason
                          ? ` · ${payment.refundReason}`
                          : ''}
                      </p>
                    </div>
                    {!refunded && (
                      <button
                        type="button"
                        onClick={() => openRefund(payment)}
                        className="touch-manipulation rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100"
                      >
                        Anular
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {tables.length === 0 ? (
          <div className="rounded-2xl border bg-surface p-8 text-center text-ink-muted sm:p-12">
            Todavía no hay mesas configuradas.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
            {tables.map((table) => {
              const tableOrderList = tableOrders(table);
              const total = getOrdersRemaining(tableOrderList);
              const occupied = table.status !== 'available' && table.status !== 'paid' && tableOrderList.length > 0;
              return (
                <button
                  type="button"
                  key={table.id}
                  disabled={!occupied}
                  onClick={() => occupied && openPayment({ kind: 'table', table })}
                  className={`min-w-0 rounded-2xl border-2 bg-surface p-4 text-left transition sm:p-5 ${
                    occupied
                      ? 'cursor-pointer border-amber-300 hover:shadow-md'
                      : 'cursor-default border-line'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Table2 className={occupied ? 'shrink-0 text-amber-500' : 'shrink-0 text-ink-muted'} />
                      <div>
                        <h2 className="text-xl font-black">Mesa {table.number}</h2>
                        <p className="truncate text-xs text-ink-muted">{zoneLabel(table.zone)}</p>
                      </div>
                    </div>
                    <span
                      className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${
                        occupied ? 'bg-amber-100 text-amber-700' : 'bg-canvas-deep text-ink-muted'
                      }`}
                    >
                      {occupied ? 'Ocupada' : 'Desocupada'}
                    </span>
                  </div>
                  {occupied ? (
                    <div className="mt-4">
                      <p className="text-sm text-ink-muted">
                        {tableOrderList.length} pedido{tableOrderList.length === 1 ? '' : 's'} en la cuenta
                      </p>
                      <p className="mt-1 text-xl font-black text-emerald-700">{money(total)}</p>
                      <p className="mt-2 text-xs font-semibold text-indigo-600">
                        Ver detalle y cobrar
                      </p>
                    </div>
                  ) : (
                    <p className="mt-8 text-center text-sm text-ink-muted">Sin pedidos activos</p>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {orphanOrders.length > 0 && (
          <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5">
            <p className="font-bold text-amber-800">Mostrador y cuentas sin mesa</p>
            <p className="mt-1 text-sm text-amber-700">
              Pedidos para llevar, de mostrador o de mesas ya eliminadas. Cobralos para que no queden pendientes.
            </p>
            <div className="mt-3 space-y-2">
              {orphanOrders.map((order) => (
                <div
                  key={order.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-surface px-3 py-2"
                >
                  <div>
                    <p className="font-bold text-ink">
                      Pedido #{getOrderDisplayNumber(order)}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {order.tableNumber
                        ? `Mesa ${order.tableNumber} · ${zoneLabel(order.zone)}`
                        : order.customerName || 'Mostrador'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-emerald-700">
                      {money(getOrdersRemaining([order]))}
                    </span>
                    <button
                      type="button"
                      onClick={() => openPayment({ kind: 'order', order })}
                      className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      Cobrar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {cashModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-3xl bg-surface p-5 shadow-2xl">
              <h2 className="text-xl font-black text-ink">
                {cashModal === 'open' ? 'Abrir caja' : 'Cerrar caja'}
              </h2>
              <p className="mt-1 text-sm text-ink-muted">
                {cashModal === 'open'
                  ? 'Ingresá el efectivo inicial del turno.'
                  : `Efectivo esperado: ${money(expectedCash)}`}
              </p>
              <label htmlFor="cash-amount" className="mt-4 block text-sm font-semibold text-ink-soft">
                {cashModal === 'open' ? 'Monto inicial' : 'Efectivo contado'}
              </label>
              <input
                id="cash-amount"
                value={cashAmount}
                onChange={(event) => setCashAmount(event.target.value)}
                inputMode="decimal"
                className="mt-1 w-full rounded-xl border border-line px-3 py-2.5 text-ink"
              />
              {cashModal === 'close' && (
                <>
                  <p className="mt-2 text-sm text-ink-muted">
                    Diferencia: <strong>{money(closingDifference)}</strong>
                  </p>
                  <label htmlFor="cash-notes" className="mt-3 block text-sm font-semibold text-ink-soft">
                    Notas (opcional)
                  </label>
                  <textarea
                    id="cash-notes"
                    value={cashNotes}
                    onChange={(event) => setCashNotes(event.target.value)}
                    rows={2}
                    className="mt-1 w-full rounded-xl border border-line px-3 py-2 text-sm text-ink"
                  />
                </>
              )}
              {cashError && <p className="mt-2 text-sm text-rose-600">{cashError}</p>}
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setCashModal(null)}
                  className="flex-1 rounded-xl border border-line px-3 py-2.5 text-sm font-semibold text-ink-soft"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => void submitCash()}
                  disabled={cashSubmitting}
                  className="flex-1 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-50"
                >
                  {cashSubmitting ? 'Guardando…' : 'Confirmar'}
                </button>
              </div>
            </div>
          </div>
        )}

        {paymentDialogTarget && (
          <PaymentDialog
            key={
              paymentDialogTarget.kind === 'table'
                ? `table-${paymentDialogTarget.tableId}`
                : `order-${paymentDialogTarget.orderId}`
            }
            target={paymentDialogTarget}
            money={money}
            sessionOpen={Boolean(session)}
            onClose={() => setPayTarget(null)}
            onCompleted={(notice) => void handlePaymentCompleted(notice)}
            onCancelOrder={handleCancelOrder}
            onCancelItem={handleCancelItem}
          />
        )}

        {cancelTarget && (
          <ConfirmDialog
            open
            title={`Cancelar pedido #${getOrderDisplayNumber(cancelTarget)}`}
            message="Se quita de la cuenta de la mesa. El motivo queda registrado para auditoría."
            inputLabel="Motivo"
            inputPlaceholder="Ej. el cliente se fue, error de carga…"
            multiline
            confirmLabel="Cancelar pedido"
            cancelLabel="Volver"
            danger
            busy={Boolean(cancelingId)}
            onCancel={() => {
              if (!cancelingId) setCancelTarget(null);
            }}
            onConfirm={(reason) => void confirmCancelOrder(reason)}
          />
        )}

        {refundTarget && (
          <ConfirmDialog
            open
            title={`Anular pago${
              refundTarget.tableNumber ? ` de mesa ${refundTarget.tableNumber}` : ''
            }`}
            message={`Se devuelven ${money(
              refundTarget.totalCharged,
            )} y la cuenta vuelve a quedar abierta. El pago original queda auditado.`}
            inputLabel="Motivo de la devolución"
            inputPlaceholder="Ej. cobro duplicado, medio de pago incorrecto…"
            multiline
            inputRequired
            confirmLabel="Anular pago"
            cancelLabel="Volver"
            danger
            busy={refundBusy}
            error={refundError}
            onCancel={() => {
              if (!refundBusy) {
                setRefundTarget(null);
                setRefundError('');
              }
            }}
            onConfirm={(reason) => void submitRefund(reason)}
          />
        )}
      </div>
    </div>
  );
}
