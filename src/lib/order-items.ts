import type { OrderItem } from '@/types/order';

const roundMoney = (value: number) => Math.round(value * 100) / 100;

export function getActiveOrderItems(items: OrderItem[]): OrderItem[] {
  return items.filter((item) => !item.canceled);
}

export function getOrderItemsTotal(items: OrderItem[]): number {
  return roundMoney(
    getActiveOrderItems(items).reduce(
      (sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 0),
      0,
    ),
  );
}

export function getOrderItemGross(item: OrderItem): number {
  return roundMoney((Number(item.price) || 0) * (Number(item.quantity) || 0));
}

export function isItemUnpaid(item: OrderItem): boolean {
  return !item.canceled && !item.paid;
}

export interface CancelOrderItemInput {
  items: OrderItem[];
  index: number;
  actor: { id: string; name: string | null };
  reason: string;
  now?: string;
}

export type CancelOrderItemResult =
  | {
      ok: true;
      items: OrderItem[];
      canceledItem: OrderItem;
      activeTotal: number;
      allCanceled: boolean;
    }
  | { ok: false; error: string };

export function cancelOrderItem({
  items,
  index,
  actor,
  reason,
  now = new Date().toISOString(),
}: CancelOrderItemInput): CancelOrderItemResult {
  const target = items[index];
  if (!target) return { ok: false, error: 'El ítem no existe.' };
  if (target.canceled) return { ok: false, error: 'El ítem ya está cancelado.' };
  if (target.paid) {
    return { ok: false, error: 'El ítem ya está cobrado. Hace falta una devolución.' };
  }
  const cleanReason = reason.trim().slice(0, 300);
  if (!cleanReason) return { ok: false, error: 'Indicá el motivo de la cancelación.' };

  const nextItems = items.map((item, itemIndex) =>
    itemIndex === index
      ? {
          ...item,
          canceled: true,
          canceledAt: now,
          canceledBy: actor.id,
          canceledByName: actor.name ?? undefined,
          cancelReason: cleanReason,
        }
      : item,
  );

  return {
    ok: true,
    items: nextItems,
    canceledItem: nextItems[index],
    activeTotal: getOrderItemsTotal(nextItems),
    allCanceled: nextItems.every((item) => item.canceled),
  };
}
