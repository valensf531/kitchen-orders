import type { Order, OrderItem, PaymentMethod } from '@/types/order';

export const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'card', 'transfer', 'other'];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  other: 'Otro',
};

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'string' && (PAYMENT_METHODS as string[]).includes(value);
}

export function normalizePaymentMethod(value: unknown): PaymentMethod {
  return isPaymentMethod(value) ? value : 'cash';
}

export const roundMoney = (value: number) => Math.round(value * 100) / 100;

export function getItemGross(item: OrderItem): number {
  return roundMoney((Number(item.price) || 0) * (Number(item.quantity) || 0));
}

export function getOrderRemaining(
  order: Pick<Order, 'total' | 'paidAmount' | 'paidAt' | 'status'>,
): number {
  if (order.status === 'canceled' || order.paidAt) return 0;
  const total = roundMoney(Number(order.total) || 0);
  const paid = roundMoney(Number(order.paidAmount) || 0);
  return Math.max(0, roundMoney(total - paid));
}

export function getOrdersRemaining(
  orders: Array<Pick<Order, 'total' | 'paidAmount' | 'paidAt' | 'status'>>,
): number {
  return roundMoney(orders.reduce((sum, order) => sum + getOrderRemaining(order), 0));
}

export interface PayableItemEntry {
  order: Order;
  item: OrderItem;
  index: number;
  gross: number;
  paid: boolean;
  canceled: boolean;
}

export function getOrderItemEntries(order: Order): PayableItemEntry[] {
  return order.items.map((item, index) => ({
    order,
    item,
    index,
    gross: getItemGross(item),
    paid: Boolean(item.paid),
    canceled: Boolean(item.canceled),
  }));
}

export function getUnpaidItemEntries(orders: Order[]): PayableItemEntry[] {
  return orders.flatMap((order) =>
    getOrderItemEntries(order).filter((entry) => !entry.paid && !entry.canceled),
  );
}

export function getPaidItemGross(
  order: Pick<Order, 'items'>,
): number {
  return roundMoney(
    order.items
      .filter((item) => item.paid && !item.canceled)
      .reduce((sum, item) => sum + getItemGross(item), 0),
  );
}

/* Si una orden tiene pagos por monto, ese dinero no está asignado a ítems.
   En ese caso no se puede volver a cobrar por ítems sin duplicar el cobro. */
export function getUnallocatedPaidAmount(
  order: Pick<Order, 'items' | 'paidAmount'>,
): number {
  return Math.max(
    0,
    roundMoney((Number(order.paidAmount) || 0) - getPaidItemGross(order)),
  );
}

export function canPayItems(orders: Array<Pick<Order, 'items' | 'paidAmount'>>): boolean {
  return orders.every((order) => getUnallocatedPaidAmount(order) <= 0.009);
}

export interface PaymentAmounts {
  grossAmount: number;
  discountAmount: number;
  appliedAmount: number;
  tipAmount: number;
  totalCharged: number;
}

export function calculatePaymentAmounts(input: {
  grossAmount: number;
  discountAmount?: number;
  tipAmount?: number;
}): PaymentAmounts {
  const grossAmount = roundMoney(Math.max(0, Number(input.grossAmount) || 0));
  const discountAmount = roundMoney(
    Math.min(grossAmount, Math.max(0, Number(input.discountAmount) || 0)),
  );
  const appliedAmount = roundMoney(grossAmount - discountAmount);
  const tipAmount = roundMoney(Math.max(0, Number(input.tipAmount) || 0));
  return {
    grossAmount,
    discountAmount,
    appliedAmount,
    tipAmount,
    totalCharged: roundMoney(appliedAmount + tipAmount),
  };
}

export function splitAmount(total: number, parts: number): number {
  const cleanParts = Math.floor(Number(parts));
  if (!Number.isFinite(cleanParts) || cleanParts < 1) return roundMoney(total);
  return roundMoney(Math.max(0, total) / cleanParts);
}
