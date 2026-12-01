import { describe, expect, it } from 'vitest';
import type { Order } from '@/types/order';
import { getOpenTableAccounts } from './dining';

function makeOrder(
  overrides: Partial<Order> & Pick<Order, 'id' | 'status' | 'createdAt'>,
): Order {
  return {
    userId: 'user-1',
    customerName: 'Cliente',
    items: [],
    total: 0,
    updatedAt: overrides.createdAt,
    ...overrides,
  } as Order;
}

const tables = [
  { id: 'table-1', number: 1 },
  { id: 'table-2', number: 2 },
];

describe('getOpenTableAccounts', () => {
  it('groups by stable tableId and legacy number + zone', () => {
    const orders = [
      makeOrder({
        id: 'a',
        status: 'processing',
        tableId: 'table-1',
        tableNumber: 1,
        zone: 'salon',
        total: 100,
        createdAt: '2026-01-01T10:00:00.000Z',
      }),
      makeOrder({
        id: 'b',
        status: 'received',
        tableNumber: 1,
        zone: 'salon',
        total: 50,
        createdAt: '2026-01-01T09:30:00.000Z',
      }),
      makeOrder({
        id: 'c',
        status: 'received',
        tableNumber: 1,
        zone: 'terraza',
        total: 999,
        createdAt: '2026-01-01T09:00:00.000Z',
      }),
      makeOrder({
        id: 'd',
        status: 'finished',
        tableId: 'table-1',
        total: 10,
        createdAt: '2026-01-01T09:45:00.000Z',
      }),
      makeOrder({
        id: 'e',
        status: 'processing',
        tableId: 'table-2',
        total: 20,
        createdAt: '2026-01-01T10:05:00.000Z',
      }),
    ];

    const accounts = getOpenTableAccounts(orders, tables, 'salon');

    expect(accounts.get('table-1')).toEqual({
      count: 3,
      total: 160,
      oldestAt: '2026-01-01T09:30:00.000Z',
    });
    expect(accounts.get('table-2')).toEqual({
      count: 1,
      total: 20,
      oldestAt: '2026-01-01T10:05:00.000Z',
    });
  });

  it('excludes canceled and paid orders', () => {
    const orders = [
      makeOrder({
        id: 'canceled',
        status: 'canceled',
        tableId: 'table-1',
        total: 100,
        createdAt: '2026-01-01T10:00:00.000Z',
      }),
      makeOrder({
        id: 'paid',
        status: 'finished',
        tableId: 'table-1',
        total: 200,
        paidAt: '2026-01-01T10:30:00.000Z',
        createdAt: '2026-01-01T10:00:00.000Z',
      }),
    ];

    expect(getOpenTableAccounts(orders, tables, 'salon').size).toBe(0);
  });

  it('returns an empty map without orders or tables', () => {
    expect(getOpenTableAccounts([], tables, 'salon').size).toBe(0);
    expect(
      getOpenTableAccounts(
        [
          makeOrder({
            id: 'a',
            status: 'received',
            tableNumber: 1,
            zone: 'salon',
            total: 30,
            createdAt: '2026-01-01T10:00:00.000Z',
          }),
        ],
        [],
        'salon',
      ).size,
    ).toBe(0);
  });
});
