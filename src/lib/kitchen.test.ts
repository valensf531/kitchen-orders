import { describe, expect, it } from 'vitest';
import type { OrderItem } from '@/types/order';
import {
  formatKitchenDuration,
  formatSyncAge,
  getKitchenCounts,
  getKitchenUrgency,
  getMinutesSince,
  getOrderTiming,
  isDrinkItem,
  partitionOrderItems,
  sortKitchenOrders,
} from './kitchen';

const NOW = new Date('2026-01-01T12:00:00.000Z').getTime();

function minutesAgo(minutes: number): string {
  return new Date(NOW - minutes * 60000).toISOString();
}

function kitchenOrder(overrides: {
  id: string;
  status: 'received' | 'processing' | 'finished' | 'canceled';
  createdAt: string;
  updatedAt?: string;
  finishedAt?: string;
  canceledAt?: string;
}) {
  return {
    status: overrides.status,
    createdAt: overrides.createdAt,
    updatedAt: overrides.updatedAt ?? overrides.createdAt,
    finishedAt: overrides.finishedAt,
    canceledAt: overrides.canceledAt,
    id: overrides.id,
  };
}

describe('getMinutesSince', () => {
  it('calculates minutes and never goes negative', () => {
    expect(getMinutesSince(minutesAgo(12), NOW)).toBeCloseTo(12);
    expect(getMinutesSince(new Date(NOW + 60000).toISOString(), NOW)).toBe(0);
    expect(getMinutesSince(undefined, NOW)).toBe(0);
    expect(getMinutesSince('no-es-fecha', NOW)).toBe(0);
  });
});

describe('getKitchenUrgency', () => {
  it('uses the two warning tiers for active orders', () => {
    expect(getKitchenUrgency(14.9, 'received')).toBe('normal');
    expect(getKitchenUrgency(15, 'received')).toBe('warning');
    expect(getKitchenUrgency(24.9, 'processing')).toBe('warning');
    expect(getKitchenUrgency(25, 'processing')).toBe('critical');
  });

  it('never marks completed orders as urgent', () => {
    expect(getKitchenUrgency(90, 'finished')).toBe('normal');
    expect(getKitchenUrgency(90, 'canceled')).toBe('normal');
  });
});

describe('sortKitchenOrders', () => {
  it('keeps the active queue in arrival order', () => {
    const orders = [
      kitchenOrder({ id: 'nuevo', status: 'received', createdAt: minutesAgo(2) }),
      kitchenOrder({ id: 'viejo', status: 'processing', createdAt: minutesAgo(20) }),
      kitchenOrder({ id: 'medio', status: 'received', createdAt: minutesAgo(8) }),
    ];

    expect(sortKitchenOrders(orders, 'active').map((order) => order.id)).toEqual([
      'viejo',
      'medio',
      'nuevo',
    ]);
  });

  it('shows the most recently finished and canceled orders first', () => {
    const finished = [
      kitchenOrder({
        id: 'a',
        status: 'finished',
        createdAt: minutesAgo(60),
        finishedAt: minutesAgo(30),
      }),
      kitchenOrder({
        id: 'b',
        status: 'finished',
        createdAt: minutesAgo(50),
        finishedAt: minutesAgo(5),
      }),
    ];
    const canceled = [
      kitchenOrder({
        id: 'c',
        status: 'canceled',
        createdAt: minutesAgo(40),
        canceledAt: minutesAgo(25),
      }),
      kitchenOrder({
        id: 'd',
        status: 'canceled',
        createdAt: minutesAgo(35),
        canceledAt: minutesAgo(3),
      }),
    ];

    expect(sortKitchenOrders(finished, 'finished').map((order) => order.id)).toEqual(['b', 'a']);
    expect(sortKitchenOrders(canceled, 'canceled').map((order) => order.id)).toEqual(['d', 'c']);
  });
});

describe('getKitchenCounts', () => {
  it('counts statuses and attention thresholds', () => {
    const counts = getKitchenCounts(
      [
        kitchenOrder({ id: '1', status: 'received', createdAt: minutesAgo(30) }),
        kitchenOrder({ id: '2', status: 'processing', createdAt: minutesAgo(18) }),
        kitchenOrder({ id: '3', status: 'received', createdAt: minutesAgo(5) }),
        kitchenOrder({ id: '4', status: 'finished', createdAt: minutesAgo(90) }),
        kitchenOrder({ id: '5', status: 'canceled', createdAt: minutesAgo(10) }),
      ],
      NOW,
    );

    expect(counts).toMatchObject({
      active: 3,
      received: 2,
      processing: 1,
      finished: 1,
      canceled: 1,
      attention: 2,
      overdue: 1,
    });
  });
});

describe('isDrinkItem / partitionOrderItems', () => {
  it('detects drinks by category and by name fallback', () => {
    expect(isDrinkItem({ category: 'drink', name: 'Cualquier cosa' })).toBe(true);
    expect(isDrinkItem({ name: 'Agua mineral' })).toBe(true);
    expect(isDrinkItem({ name: 'Café con leche' })).toBe(true);
    expect(isDrinkItem({ name: 'Milanesa con papas' })).toBe(false);
  });

  it('keeps the original index so delivery can update the right item', () => {
    const items: OrderItem[] = [
      { name: 'Milanesa', quantity: 1 },
      { name: 'Agua', quantity: 2 },
      { name: 'Ensalada', quantity: 1, canceled: true },
    ];

    const { food, drinks } = partitionOrderItems(items);

    expect(food.map((entry) => entry.index)).toEqual([0]);
    expect(drinks.map((entry) => entry.index)).toEqual([1]);
    expect(drinks[0].item.name).toBe('Agua');
  });
});

describe('getOrderTiming', () => {
  it('measures elapsed, waiting and cooking time per status', () => {
    const order = {
      status: 'processing' as const,
      createdAt: minutesAgo(20),
      processingAt: minutesAgo(12),
      updatedAt: minutesAgo(12),
    };

    const timing = getOrderTiming(order, NOW);
    expect(Math.round(timing.totalMs / 60000)).toBe(20);
    expect(Math.round(timing.receivedMs / 60000)).toBe(8);
    expect(Math.round(timing.processingMs / 60000)).toBe(12);
  });

  it('freezes total time for finished and canceled orders', () => {
    const finished = getOrderTiming(
      {
        status: 'finished',
        createdAt: minutesAgo(40),
        processingAt: minutesAgo(30),
        finishedAt: minutesAgo(10),
        updatedAt: minutesAgo(10),
      },
      NOW,
    );
    expect(Math.round(finished.totalMs / 60000)).toBe(30);
    expect(Math.round(finished.processingMs / 60000)).toBe(20);

    const canceled = getOrderTiming(
      {
        status: 'canceled',
        createdAt: minutesAgo(40),
        canceledAt: minutesAgo(20),
        updatedAt: minutesAgo(20),
      },
      NOW,
    );
    expect(Math.round(canceled.totalMs / 60000)).toBe(20);
  });
});

describe('formatKitchenDuration', () => {
  it('formats compact durations for the board', () => {
    expect(formatKitchenDuration(0)).toBe('00:00');
    expect(formatKitchenDuration(65_000)).toBe('01:05');
    expect(formatKitchenDuration(3_725_000)).toBe('1h 02m');
    expect(formatKitchenDuration(-1)).toBe('—');
    expect(formatKitchenDuration(Number.NaN)).toBe('—');
  });
});

describe('formatSyncAge', () => {
  it('summarizes how old the last sync is', () => {
    expect(formatSyncAge(null, NOW)).toBe('sin datos');
    expect(formatSyncAge(NOW - 2_000, NOW)).toBe('ahora');
    expect(formatSyncAge(NOW - 18_000, NOW)).toBe('hace 18s');
    expect(formatSyncAge(NOW - 185_000, NOW)).toBe('hace 3m');
  });
});
