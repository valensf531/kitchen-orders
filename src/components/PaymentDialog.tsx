'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Banknote,
  Check,
  CreditCard,
  Receipt,
  Split,
  X,
} from 'lucide-react';
import type { Order, PaymentMethod } from '@/types/order';
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  calculatePaymentAmounts,
  canPayItems,
  getOrderItemEntries,
  getOrderRemaining,
  getOrdersRemaining,
  getUnpaidItemEntries,
  roundMoney,
  splitAmount,
} from '@/lib/payments';
import { summarizeModifiers } from '@/lib/menu-options';
import { getOrderDisplayNumber } from '@/lib/order-number';
import { ConfirmDialog } from './ConfirmDialog';

export interface PaymentDialogTarget {
  kind: 'table' | 'order';
  title: string;
  subtitle: string;
  tableId?: string;
  orderId?: string;
  orders: Order[];
}

interface PaymentDialogProps {
  target: PaymentDialogTarget;
  money: (value: number) => string;
  sessionOpen: boolean;
  onClose: () => void;
  onCompleted: (notice: string) => void;
  onCancelOrder: (order: Order) => void;
  onCancelItem: (
    order: Order,
    itemIndex: number,
    reason: string,
  ) => Promise<void>;
}

type PaymentMode = 'full' | 'items' | 'amount';

const itemKey = (orderId: string, index: number) => `${orderId}:${index}`;

export function PaymentDialog({
  target,
  money,
  sessionOpen,
  onClose,
  onCompleted,
  onCancelOrder,
  onCancelItem,
}: PaymentDialogProps) {
  const [mode, setMode] = useState<PaymentMode>('full');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [amountInput, setAmountInput] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [tipInput, setTipInput] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [itemToCancel, setItemToCancel] = useState<{
    order: Order;
    index: number;
    name: string;
  } | null>(null);
  const [cancelingItem, setCancelingItem] = useState(false);

  const remaining = useMemo(() => getOrdersRemaining(target.orders), [target.orders]);
  const itemModeAvailable = useMemo(
    () => canPayItems(target.orders),
    [target.orders],
  );
  const unpaidEntries = useMemo(
    () => getUnpaidItemEntries(target.orders),
    [target.orders],
  );
  const selectedEntries = useMemo(
    () =>
      unpaidEntries.filter((entry) =>
        selected.has(itemKey(entry.order.id, entry.index)),
      ),
    [unpaidEntries, selected],
  );
  const selectedGross = useMemo(
    () => roundMoney(selectedEntries.reduce((sum, entry) => sum + entry.gross, 0)),
    [selectedEntries],
  );

  const gross =
    mode === 'full'
      ? remaining
      : mode === 'items'
        ? selectedGross
        : Math.max(0, Number(amountInput.replace(',', '.')) || 0);
  const rawDiscount = Math.max(0, Number(discountInput.replace(',', '.')) || 0);
  const rawTip = Math.max(0, Number(tipInput.replace(',', '.')) || 0);
  const discount = Math.min(rawDiscount, gross);
  const amounts = calculatePaymentAmounts({
    grossAmount: gross,
    discountAmount: discount,
    tipAmount: rawTip,
  });
  const overRemaining = gross > remaining + 0.009;
  const invalidDiscount = rawDiscount > gross + 0.009;
  const remainingAfter = Math.max(0, roundMoney(remaining - gross));
  const willClose = gross > 0 && gross >= remaining - 0.009;
  const canSubmit =
    !submitting &&
    gross > 0 &&
    !overRemaining &&
    !invalidDiscount &&
    (mode !== 'items' || (selectedEntries.length > 0 && itemModeAvailable)) &&
    (mode !== 'amount' || Number.isFinite(gross)) &&
    remaining > 0;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || submitting || itemToCancel) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [itemToCancel, onClose, submitting]);

  const changeMode = (next: PaymentMode) => {
    setError('');
    setMode(next);
    if (next === 'amount' && !amountInput) {
      setAmountInput(remaining.toFixed(2));
    }
  };

  const toggleItem = (orderId: string, index: number) => {
    const key = itemKey(orderId, index);
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedEntries.length === unpaidEntries.length) {
      setSelected(new Set());
      return;
    }
    setSelected(new Set(unpaidEntries.map((entry) => itemKey(entry.order.id, entry.index))));
  };

  const confirmCancelItem = async (reason: string) => {
    if (!itemToCancel) return;
    setCancelingItem(true);
    setError('');
    try {
      await onCancelItem(itemToCancel.order, itemToCancel.index, reason);
      setSelected((current) => {
        const next = new Set(current);
        next.delete(itemKey(itemToCancel.order.id, itemToCancel.index));
        return next;
      });
      setItemToCancel(null);
    } catch (cancelError) {
      setError(
        cancelError instanceof Error
          ? cancelError.message
          : 'No se pudo cancelar el ítem.',
      );
      setItemToCancel(null);
    } finally {
      setCancelingItem(false);
    }
  };

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target:
            target.kind === 'table'
              ? { kind: 'table', tableId: target.tableId }
              : { kind: 'order', orderId: target.orderId },
          grossAmount: mode === 'items' ? undefined : amounts.grossAmount,
          itemAllocations:
            mode === 'items'
              ? selectedEntries.map((entry) => ({
                  orderId: entry.order.id,
                  itemIndex: entry.index,
                }))
              : undefined,
          discountAmount: rawDiscount,
          tipAmount: rawTip,
          paymentMethod: method,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setError(data?.error || 'No se pudo registrar el pago.');
        return;
      }
      onCompleted(
        data.closed
          ? `Cobro registrado: ${money(Number(data.payment?.totalCharged) || amounts.totalCharged)}.`
          : `Pago parcial registrado. Saldo pendiente: ${money(Number(data.remaining) || remainingAfter)}.`,
      );
    } catch {
      setError('Error de red. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-sm sm:items-center sm:p-4"
      role="presentation"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-dialog-title"
        className="sheet-in flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[90vh] sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b p-4 sm:p-5">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-600">
              Cuenta
            </p>
            <h2 id="payment-dialog-title" className="mt-1 truncate text-xl font-black sm:text-2xl">
              {target.title}
            </h2>
            <p className="truncate text-sm text-slate-500">{target.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 disabled:opacity-50"
            aria-label="Cerrar cobro"
            autoFocus
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div
          className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)' }}
        >
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Saldo pendiente
              </p>
              <p className="text-2xl font-black text-slate-900">{money(remaining)}</p>
            </div>
            <p className="text-xs text-slate-500">
              {target.orders.length} pedido{target.orders.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="space-y-3">
            {target.orders.map((order) => {
              const entries = getOrderItemEntries(order);
              const orderRemaining = getOrderRemaining(order);
              const canCancelOrder = (order.paidAmount ?? 0) <= 0;
              return (
                <div key={order.id} className="rounded-2xl border border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-800">
                        Pedido #{getOrderDisplayNumber(order)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          order.status === 'finished'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {order.status === 'finished' ? 'Terminado' : 'En curso'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-500">
                        Saldo {money(orderRemaining)}
                      </span>
                      {canCancelOrder && (
                        <button
                          type="button"
                          onClick={() => onCancelOrder(order)}
                          className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-50 hover:text-rose-600"
                          aria-label={`Cancelar pedido ${getOrderDisplayNumber(order)}`}
                          title="Cancelar pedido completo"
                        >
                          <Ban className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {entries.map((entry) => {
                      const key = itemKey(order.id, entry.index);
                      const selectedItem = selected.has(key);
                      const selectable =
                        mode === 'items' && !entry.paid && !entry.canceled;
                      const canCancelItem =
                        !entry.paid &&
                        !entry.canceled &&
                        (order.paidAmount ?? 0) <= 0;
                      return (
                        <div
                          key={key}
                          className={`flex items-center gap-2 px-3 py-2.5 ${
                            entry.canceled ? 'opacity-60' : ''
                          }`}
                        >
                          <button
                            type="button"
                            disabled={!selectable}
                            onClick={() => toggleItem(order.id, entry.index)}
                            aria-pressed={selectedItem}
                            className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left ${
                              selectable ? 'cursor-pointer' : 'cursor-default'
                            }`}
                          >
                            {mode === 'items' && !entry.paid && !entry.canceled ? (
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 ${
                                  selectedItem
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-slate-300 bg-white'
                                }`}
                              >
                                {selectedItem && <Check className="h-3 w-3" />}
                              </span>
                            ) : (
                              <span className="w-5 shrink-0" />
                            )}
                            <span className="min-w-0 flex-1">
                              <span
                                className={`block text-sm font-medium ${
                                  entry.canceled
                                    ? 'text-slate-400 line-through'
                                    : 'text-slate-700'
                                }`}
                              >
                                {entry.item.quantity}× {entry.item.name}
                              </span>
                              {(entry.item.modifiers?.length ?? 0) > 0 && (
                                <span className="block text-[11px] text-slate-400">
                                  {summarizeModifiers(entry.item.modifiers)}
                                </span>
                              )}
                              {entry.item.notes && (
                                <span className="block text-[11px] italic text-amber-700">
                                  “{entry.item.notes}”
                                </span>
                              )}
                              {entry.canceled && entry.item.cancelReason && (
                                <span className="block text-[11px] text-slate-400">
                                  Motivo: {entry.item.cancelReason}
                                </span>
                              )}
                            </span>
                          </button>

                          <span className="shrink-0 text-sm font-semibold text-slate-600">
                            {money(entry.gross)}
                          </span>

                          {entry.canceled ? (
                            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold uppercase text-slate-500">
                              Cancelado
                            </span>
                          ) : entry.paid ? (
                            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold uppercase text-emerald-700">
                              Cobrado
                            </span>
                          ) : canCancelItem ? (
                            <button
                              type="button"
                              onClick={() =>
                                setItemToCancel({
                                  order,
                                  index: entry.index,
                                  name: entry.item.name,
                                })
                              }
                              className="shrink-0 rounded-lg p-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-500"
                              aria-label={`Cancelar ${entry.item.name}`}
                              title="Cancelar este ítem"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5">
            <p className="mb-2 text-sm font-semibold text-slate-600">Forma de cobro</p>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Forma de cobro">
              {(
                [
                  ['full', 'Cuenta completa'],
                  ['items', 'Por ítems'],
                  ['amount', 'Otro monto'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  disabled={value === 'items' && !itemModeAvailable}
                  onClick={() => changeMode(value)}
                  aria-pressed={mode === value}
                  className={`rounded-xl border px-2 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:text-sm ${
                    mode === value
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {!itemModeAvailable && (
              <p className="mt-2 text-[11px] text-amber-600">
                La cuenta ya tiene pagos por monto. Para no duplicar el cobro,
                continuá con Cuenta completa u Otro monto.
              </p>
            )}
          </div>

          {mode === 'items' && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div>
                <p className="text-xs font-semibold text-slate-500">Ítems seleccionados</p>
                <p className="font-bold text-slate-900">{money(selectedGross)}</p>
              </div>
              <button
                type="button"
                onClick={toggleAll}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                {selectedEntries.length === unpaidEntries.length
                  ? 'Quitar selección'
                  : 'Seleccionar todo'}
              </button>
            </div>
          )}

          {mode === 'amount' && (
            <div className="mt-3 rounded-xl border border-slate-200 p-3">
              <label
                htmlFor="payment-amount"
                className="mb-1.5 block text-sm font-semibold text-slate-600"
              >
                Monto de la cuenta a saldar
              </label>
              <input
                id="payment-amount"
                value={amountInput}
                onChange={(event) => setAmountInput(event.target.value)}
                inputMode="decimal"
                className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-base text-slate-900 sm:text-sm"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Split className="h-3.5 w-3.5 text-slate-400" />
                {[2, 3, 4].map((parts) => (
                  <button
                    key={parts}
                    type="button"
                    onClick={() => setAmountInput(splitAmount(remaining, parts).toFixed(2))}
                    className="rounded-full border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    ÷{parts}
                  </button>
                ))}
                <span className="text-[11px] text-slate-400">
                  Cobra una parte y deja saldo.
                </span>
              </div>
            </div>
          )}

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="payment-discount"
                className="mb-1.5 block text-sm font-semibold text-slate-600"
              >
                Descuento
              </label>
              <input
                id="payment-discount"
                value={discountInput}
                onChange={(event) => setDiscountInput(event.target.value)}
                inputMode="decimal"
                placeholder="0"
                className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-base text-slate-900 sm:text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="payment-tip"
                className="mb-1.5 block text-sm font-semibold text-slate-600"
              >
                Propina
              </label>
              <input
                id="payment-tip"
                value={tipInput}
                onChange={(event) => setTipInput(event.target.value)}
                inputMode="decimal"
                placeholder="0"
                className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-base text-slate-900 sm:text-sm"
              />
            </div>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400">
            El descuento reduce lo que paga el cliente; el monto saldado es el
            que baja el saldo de la cuenta.
          </p>

          <div className="mt-4">
            <p className="mb-2 text-sm font-semibold text-slate-600">Medio de pago</p>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_METHODS.map((methodOption) => {
                const Icon =
                  methodOption === 'card'
                    ? CreditCard
                    : methodOption === 'cash'
                      ? Banknote
                      : Receipt;
                return (
                  <button
                    key={methodOption}
                    type="button"
                    onClick={() => setMethod(methodOption)}
                    aria-pressed={method === methodOption}
                    className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold ${
                      method === methodOption
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {PAYMENT_METHOD_LABELS[methodOption]}
                  </button>
                );
              })}
            </div>
          </div>

          {!sessionOpen && (
            <p className="mt-3 text-xs text-amber-600">
              No hay caja abierta: se abrirá automáticamente al confirmar el cobro.
            </p>
          )}

          {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
          {overRemaining && (
            <p className="mt-2 text-sm text-rose-600">
              El importe no puede superar el saldo pendiente.
            </p>
          )}
          {invalidDiscount && (
            <p className="mt-2 text-sm text-rose-600">
              El descuento no puede superar el importe del cobro.
            </p>
          )}

          <div className="mt-4 space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Este pago salda</span>
              <span>{money(gross)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Descuento</span>
              <span>- {money(amounts.discountAmount)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Propina</span>
              <span>+ {money(amounts.tipAmount)}</span>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-base font-black">
              <span>Total a cobrar</span>
              <span className="text-emerald-700">{money(amounts.totalCharged)}</span>
            </div>
            <div className="flex justify-between text-xs text-slate-400">
              <span>Saldo después del pago</span>
              <span>{money(remainingAfter)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canSubmit}
            className="mt-4 w-full rounded-xl bg-emerald-600 py-3.5 font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting
              ? 'Registrando cobro…'
              : willClose
                ? target.kind === 'table'
                  ? 'Cobrar y liberar mesa'
                  : 'Confirmar cobro'
                : 'Registrar pago parcial'}
          </button>
        </div>
      </div>
    </div>

      {itemToCancel && (
        <ConfirmDialog
          open
          title={`Cancelar ${itemToCancel.name}`}
          message="Se quita de la cuenta y se repone el stock. El motivo queda registrado."
          inputLabel="Motivo"
          inputPlaceholder="Ej. se terminó, error de carga…"
          inputRequired
          multiline
          confirmLabel="Cancelar ítem"
          cancelLabel="Volver"
          danger
          busy={cancelingItem}
          onCancel={() => {
            if (!cancelingItem) setItemToCancel(null);
          }}
          onConfirm={(reason) => void confirmCancelItem(reason)}
        />
      )}
    </>
  );
}
