import { describe, expect, it } from 'vitest';
import type { Order, OrderItem } from '@/types/order';
import {
  calculatePaymentAmounts,
  canPayItems,
  getItemGross,
  getOrderItemEntries,
  getOrderRemaining,
  getOrdersRemaining,
  getPaidItemGross,
  getUnallocatedPaidAmount,
  getUnpaidItemEntries,
  isPaymentMethod,
  normalizePaymentMethod,
  splitAmount,
} from '@/lib/payments';

function makeOrder(
  overrides: Partial<Order> & Pick<Order, 'id' | 'status' | 'createdAt'>,
): Order {
  return {
    userId: 'u',
    customerName: 'Cliente',
    items: [],
    total: 0,
    updatedAt: overrides.createdAt,
    ...overrides,
  } as Order;
}

const items: OrderItem[] = [
  { name: 'Milanesa', quantity: 2, price: 10 },
  { name: 'Agua', quantity: 1, price: 3, paid: true },
  { name: 'Ensalada', quantity: 1, price: 5, canceled: true },
];

describe('payments', () => {
  it('reconoce medios válidos', () => {
    expect(isPaymentMethod('cash')).toBe(true);
    expect(isPaymentMethod('card')).toBe(true);
    expect(isPaymentMethod('transfer')).toBe(true);
    expect(isPaymentMethod('other')).toBe(true);
  });

  it('rechaza valores desconocidos y normaliza a efectivo', () => {
    expect(isPaymentMethod('bitcoin')).toBe(false);
    expect(normalizePaymentMethod('card')).toBe('card');
    expect(normalizePaymentMethod('bitcoin')).toBe('cash');
    expect(normalizePaymentMethod(undefined)).toBe('cash');
  });

  it('calcula saldo pendiente, ítems cobrables y montos', () => {
    const order = makeOrder({
      id: 'o1',
      status: 'finished',
      createdAt: '2026-01-01T10:00:00.000Z',
      items,
      total: 28,
      paidAmount: 3,
    });

    expect(getItemGross(items[0])).toBe(20);
    expect(getOrderRemaining(order)).toBe(25);
    expect(getOrdersRemaining([order])).toBe(25);
    expect(getOrderItemEntries(order).map((entry) => entry.gross)).toEqual([20, 3, 5]);
    expect(getUnpaidItemEntries([order]).map((entry) => entry.index)).toEqual([0]);
    expect(
      calculatePaymentAmounts({ grossAmount: 100, discountAmount: 10, tipAmount: 5 }),
    ).toEqual({
      grossAmount: 100,
      discountAmount: 10,
      appliedAmount: 90,
      tipAmount: 5,
      totalCharged: 95,
    });
  });

  it('nunca deja el descuento por encima del bruto', () => {
    expect(
      calculatePaymentAmounts({ grossAmount: 20, discountAmount: 50 }).appliedAmount,
    ).toBe(0);
    expect(splitAmount(100, 3)).toBe(33.33);
    expect(splitAmount(100, 0)).toBe(100);
  });

  it('detecta pagos por monto que todavía no están asignados a ítems', () => {
    const itemPaid = makeOrder({
      id: 'o4',
      status: 'finished',
      createdAt: '2026-01-01T10:00:00.000Z',
      items: [
        { name: 'Milanesa', quantity: 1, price: 20, paid: true },
        { name: 'Agua', quantity: 1, price: 5 },
      ],
      total: 25,
      paidAmount: 20,
    });
    const amountPaid = makeOrder({
      id: 'o5',
      status: 'finished',
      createdAt: '2026-01-01T10:00:00.000Z',
      items: [
        { name: 'Milanesa', quantity: 1, price: 20 },
        { name: 'Agua', quantity: 1, price: 5 },
      ],
      total: 25,
      paidAmount: 10,
    });

    expect(getPaidItemGross(itemPaid)).toBe(20);
    expect(getUnallocatedPaidAmount(itemPaid)).toBe(0);
    expect(canPayItems([itemPaid])).toBe(true);

    expect(getPaidItemGross(amountPaid)).toBe(0);
    expect(getUnallocatedPaidAmount(amountPaid)).toBe(10);
    expect(canPayItems([amountPaid])).toBe(false);
  });

  it('un pedido cobrado o cancelado no tiene saldo', () => {
    const paid = makeOrder({
      id: 'o2',
      status: 'finished',
      createdAt: '2026-01-01T10:00:00.000Z',
      total: 20,
      paidAt: '2026-01-01T11:00:00.000Z',
    });
    const canceled = makeOrder({
      id: 'o3',
      status: 'canceled',
      createdAt: '2026-01-01T10:00:00.000Z',
      total: 30,
    });
    expect(getOrderRemaining(paid)).toBe(0);
    expect(getOrderRemaining(canceled)).toBe(0);
  });
});
