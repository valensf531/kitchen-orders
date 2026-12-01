import { describe, expect, it } from 'vitest';
import type { OrderItem } from '@/types/order';
import {
  cancelOrderItem,
  getActiveOrderItems,
  getOrderItemGross,
  getOrderItemsTotal,
  isItemUnpaid,
} from './order-items';

const actor = { id: 'user-1', name: 'Mozo' };
const items: OrderItem[] = [
  { name: 'Milanesa', quantity: 2, price: 10 },
  { name: 'Agua', quantity: 1, price: 3 },
];

describe('order item helpers', () => {
  it('calculates the active total ignoring canceled items', () => {
    expect(getOrderItemsTotal(items)).toBe(23);
    expect(
      getOrderItemsTotal([
        items[0],
        { ...items[1], canceled: true },
      ]),
    ).toBe(20);
  });

  it('detects paid and canceled items', () => {
    expect(isItemUnpaid(items[0])).toBe(true);
    expect(isItemUnpaid({ ...items[0], paid: true })).toBe(false);
    expect(isItemUnpaid({ ...items[0], canceled: true })).toBe(false);
    expect(getActiveOrderItems([items[0], { ...items[1], canceled: true }])).toEqual([
      items[0],
    ]);
    expect(getOrderItemGross(items[0])).toBe(20);
  });
});

describe('cancelOrderItem', () => {
  it('marks the item as canceled and recalculates the active total', () => {
    const result = cancelOrderItem({
      items,
      index: 1,
      actor,
      reason: '  sin hielo  ',
      now: '2026-01-01T12:00:00.000Z',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.activeTotal).toBe(20);
    expect(result.allCanceled).toBe(false);
    expect(result.canceledItem).toMatchObject({
      name: 'Agua',
      canceled: true,
      canceledBy: 'user-1',
      canceledByName: 'Mozo',
      cancelReason: 'sin hielo',
      canceledAt: '2026-01-01T12:00:00.000Z',
    });
  });

  it('rejects missing, already canceled or paid items and empty reasons', () => {
    expect(cancelOrderItem({ items, index: 9, actor, reason: 'x' }).ok).toBe(false);
    expect(
      cancelOrderItem({
        items: [{ ...items[0], canceled: true }],
        index: 0,
        actor,
        reason: 'x',
      }).ok,
    ).toBe(false);
    expect(
      cancelOrderItem({
        items: [{ ...items[0], paid: true }],
        index: 0,
        actor,
        reason: 'x',
      }).ok,
    ).toBe(false);
    expect(cancelOrderItem({ items, index: 0, actor, reason: '   ' }).ok).toBe(false);
  });

  it('reports when every item ends up canceled', () => {
    const result = cancelOrderItem({
      items: [{ name: 'Agua', quantity: 1, price: 3 }],
      index: 0,
      actor,
      reason: 'se fue',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.allCanceled).toBe(true);
    expect(result.activeTotal).toBe(0);
  });
});
