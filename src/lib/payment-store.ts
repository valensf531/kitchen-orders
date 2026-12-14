import { getSql, withTransaction, type Sql } from '@/lib/db';
import type { OrderItem, PaymentMethod } from '@/types/order';
import {
  calculatePaymentAmounts,
  canPayItems,
  getItemGross,
  getOrderRemaining,
  roundMoney,
} from '@/lib/payments';

export type PaymentTarget =
  | {
      kind: 'table';
      tableId: string;
      tableNumber: number;
      zone?: string | null;
    }
  | { kind: 'order'; orderId: string };

export interface CreatePaymentInput {
  userId: string;
  target: PaymentTarget;
  /* Bruto de la cuenta que salda este cobro. Si se envían ítems, se calcula
     en el servidor y este valor se ignora. */
  grossAmount?: number;
  itemAllocations?: Array<{ orderId: string; itemIndex: number }>;
  discountAmount?: number;
  tipAmount?: number;
  method: PaymentMethod;
  cashSessionId: string;
  paidBy: string;
  paidByName: string | null;
  notes?: string;
}

export interface PaymentRecord {
  id: string;
  userId: string;
  cashSessionId: string | null;
  orderId: string | null;
  tableId: string | null;
  tableNumber: number | null;
  tableZone: string | null;
  method: PaymentMethod;
  grossAmount: number;
  discountAmount: number;
  appliedAmount: number;
  tipAmount: number;
  totalCharged: number;
  paidBy: string | null;
  paidByName: string | null;
  notes: string | null;
  createdAt: string;
  refundedAt: string | null;
  refundedBy: string | null;
  refundedByName: string | null;
  refundReason: string | null;
  refundSessionId: string | null;
}

export interface RefundPaymentInput {
  userId: string;
  paymentId: string;
  reason: string;
  actor: { id: string; name: string | null };
  cashSessionId: string;
}

export interface RefundPaymentResult {
  payment: PaymentRecord;
  reopenedOrders: string[];
  tableId: string | null;
}

export interface CreatePaymentResult {
  payment: PaymentRecord;
  remaining: number;
  closed: boolean;
}

export class PaymentError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type PaymentOrderRow = {
  id: string;
  user_id: string;
  status: string;
  items: OrderItem[] | string | null;
  total: string | number;
  paid_amount: string | number | null;
  paid_at: string | null;
  table_id: string | null;
  table_number: number | null;
  zone: string | null;
  created_at: string;
};

type PaymentRow = {
  id: string;
  user_id: string;
  cash_session_id: string | null;
  order_id: string | null;
  table_id: string | null;
  table_number: number | null;
  table_zone: string | null;
  method: string;
  gross_amount: string | number;
  discount_amount: string | number;
  applied_amount: string | number;
  tip_amount: string | number;
  total_charged: string | number;
  paid_by: string | null;
  paid_by_name: string | null;
  notes: string | null;
  created_at: string;
  refunded_at: string | null;
  refunded_by: string | null;
  refunded_by_name: string | null;
  refund_reason: string | null;
  refund_session_id: string | null;
};

const numeric = (value: string | number | null | undefined) =>
  value === null || value === undefined ? 0 : Number(value) || 0;

function parseItems(raw: PaymentOrderRow['items']): OrderItem[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mapPayment(row: PaymentRow): PaymentRecord {
  return {
    id: row.id,
    userId: row.user_id,
    cashSessionId: row.cash_session_id,
    orderId: row.order_id,
    tableId: row.table_id,
    tableNumber: row.table_number,
    tableZone: row.table_zone,
    method: row.method as PaymentMethod,
    grossAmount: numeric(row.gross_amount),
    discountAmount: numeric(row.discount_amount),
    appliedAmount: numeric(row.applied_amount),
    tipAmount: numeric(row.tip_amount),
    totalCharged: numeric(row.total_charged),
    paidBy: row.paid_by,
    paidByName: row.paid_by_name,
    notes: row.notes,
    createdAt: row.created_at,
    refundedAt: row.refunded_at,
    refundedBy: row.refunded_by,
    refundedByName: row.refunded_by_name,
    refundReason: row.refund_reason,
    refundSessionId: row.refund_session_id,
  };
}

function buildPaymentId(): string {
  const time = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 9).toUpperCase();
  return `PAY-${time}-${rand}`;
}

class PaymentStore {
  private async loadOrdersForTarget(
    sql: Sql,
    userId: string,
    target: PaymentTarget,
  ): Promise<PaymentOrderRow[]> {
    if (target.kind === 'order') {
      const rows = await sql`
        SELECT id, user_id, status, items, total, paid_amount, paid_at,
               table_id, table_number, zone, created_at
        FROM orders
        WHERE id = ${target.orderId} AND user_id = ${userId}
        FOR UPDATE
      `;
      return rows as unknown as PaymentOrderRow[];
    }

    const rows = await sql`
      SELECT id, user_id, status, items, total, paid_amount, paid_at,
             table_id, table_number, zone, created_at
      FROM orders
      WHERE user_id = ${userId}
        AND status != 'canceled'
        AND paid_at IS NULL
        AND (
          table_id = ${target.tableId}
          OR (
            table_id IS NULL
            AND table_number = ${target.tableNumber}
            AND (${target.zone ?? null}::text IS NULL OR zone = ${target.zone ?? null} OR zone IS NULL)
          )
        )
      ORDER BY created_at
      FOR UPDATE
    `;
    return rows as unknown as PaymentOrderRow[];
  }

  private async getRemaining(
    sql: Sql,
    userId: string,
    target: PaymentTarget,
  ): Promise<number> {
    if (target.kind === 'table') {
      const rows = await sql`
        SELECT COALESCE(SUM(GREATEST(0, total - paid_amount)), 0) AS remaining
        FROM orders
        WHERE user_id = ${userId}
          AND status != 'canceled'
          AND paid_at IS NULL
          AND (
            table_id = ${target.tableId}
            OR (
              table_id IS NULL
              AND table_number = ${target.tableNumber}
              AND (${target.zone ?? null}::text IS NULL OR zone = ${target.zone ?? null} OR zone IS NULL)
            )
          )
      `;
      return numeric((rows[0] as { remaining: string | number }).remaining);
    }

    const rows = await sql`
      SELECT COALESCE(GREATEST(0, total - paid_amount), 0) AS remaining
      FROM orders
      WHERE id = ${target.orderId} AND user_id = ${userId}
        AND status != 'canceled' AND paid_at IS NULL
    `;
    return numeric((rows[0] as { remaining: string | number } | undefined)?.remaining);
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {

    const grossInput = input.grossAmount;
    const discountInput = roundMoney(Math.max(0, Number(input.discountAmount) || 0));
    const tipInput = roundMoney(Math.max(0, Number(input.tipAmount) || 0));

    return withTransaction(async (sql) => {
      const orders = await this.loadOrdersForTarget(sql, input.userId, input.target);
      if (orders.length === 0) {
        throw new PaymentError('No hay una cuenta abierta para cobrar.', 409);
      }
      if (orders.some((order) => order.status === 'canceled' || order.paid_at)) {
        throw new PaymentError('La cuenta ya está cerrada.', 409);
      }

      const parsedOrders = orders.map((order) => ({
        ...order,
        items: parseItems(order.items),
        total: numeric(order.total),
        paidAmount: numeric(order.paid_amount),
      }));
      const remaining = roundMoney(
        parsedOrders.reduce(
          (sum, order) =>
            sum +
            getOrderRemaining({
              total: order.total,
              paidAmount: order.paidAmount,
              status: order.status as 'received',
              paidAt: order.paid_at ?? undefined,
            }),
          0,
        ),
      );
      if (remaining <= 0) {
        throw new PaymentError('La cuenta no tiene saldo pendiente.', 409);
      }

      const orderById = new Map(parsedOrders.map((order) => [order.id, order]));
      if (input.itemAllocations && input.itemAllocations.length === 0) {
        throw new PaymentError('Seleccioná al menos un ítem para cobrar.');
      }
      const allocations = input.itemAllocations?.length
        ? Array.from(
            new Map(
              input.itemAllocations.map((entry) => [
                `${entry.orderId}:${entry.itemIndex}`,
                entry,
              ]),
            ).values(),
          )
        : null;

      let grossAmount: number;
      const selectedItemsByOrder = new Map<string, Array<{ index: number; gross: number }>>();

      if (allocations) {
        if (!canPayItems(parsedOrders)) {
          throw new PaymentError(
            'La cuenta tiene pagos parciales por monto. Cobrá el saldo restante sin elegir ítems.',
            409,
          );
        }
        for (const allocation of allocations) {
          const order = orderById.get(allocation.orderId);
          if (!order) {
            throw new PaymentError('El ítem no pertenece a esta cuenta.');
          }
          const item = order.items[allocation.itemIndex];
          if (!item || item.canceled || item.paid) {
            throw new PaymentError('El ítem ya no está disponible para cobrar.');
          }
          const gross = getItemGross(item);
          if (gross <= 0) {
            throw new PaymentError('El ítem no tiene un importe válido.');
          }
          const list = selectedItemsByOrder.get(order.id) ?? [];
          list.push({ index: allocation.itemIndex, gross });
          selectedItemsByOrder.set(order.id, list);
        }
        grossAmount = roundMoney(
          Array.from(selectedItemsByOrder.values())
            .flat()
            .reduce((sum, item) => sum + item.gross, 0),
        );
      } else {
        grossAmount =
          grossInput === undefined || grossInput === null
            ? remaining
            : roundMoney(Number(grossInput));
      }

      if (grossAmount <= 0) {
        throw new PaymentError('El importe a cobrar debe ser mayor a cero.');
      }
      if (grossAmount > remaining + 0.009) {
        throw new PaymentError('El importe supera el saldo pendiente.');
      }
      if (Math.abs(grossAmount - remaining) < 0.01) {
        grossAmount = remaining;
      }
      if (discountInput > grossAmount + 0.009) {
        throw new PaymentError('El descuento no puede superar el importe del cobro.');
      }

      const amounts = calculatePaymentAmounts({
        grossAmount,
        discountAmount: discountInput,
        tipAmount: tipInput,
      });

      const paymentId = buildPaymentId();
      const now = new Date().toISOString();
      const firstOrder = parsedOrders[0];
      const tableId =
        input.target.kind === 'table' ? input.target.tableId : firstOrder.table_id;
      const tableNumber =
        input.target.kind === 'table'
          ? input.target.tableNumber
          : firstOrder.table_number;
      const tableZone =
        input.target.kind === 'table' ? input.target.zone ?? null : firstOrder.zone;
      const orderId =
        input.target.kind === 'order'
          ? input.target.orderId
          : parsedOrders.length === 1
            ? parsedOrders[0].id
            : null;

      const inserted = await sql`
        INSERT INTO order_payments (
          id, user_id, cash_session_id, order_id, table_id, table_number, table_zone,
          method, gross_amount, discount_amount, applied_amount, tip_amount,
          total_charged, paid_by, paid_by_name, notes, created_at
        ) VALUES (
          ${paymentId}, ${input.userId}, ${input.cashSessionId}, ${orderId},
          ${tableId}, ${tableNumber}, ${tableZone}, ${input.method},
          ${amounts.grossAmount}, ${amounts.discountAmount}, ${amounts.appliedAmount},
          ${amounts.tipAmount}, ${amounts.totalCharged}, ${input.paidBy},
          ${input.paidByName}, ${input.notes ?? null}, ${now}
        )
        RETURNING *
      `;

      const updates = new Map<
        string,
        { items: OrderItem[]; paidAmount: number; markPaid: boolean }
      >();
      let remainingToAllocate = amounts.grossAmount;

      for (const order of parsedOrders) {
        const selected = selectedItemsByOrder.get(order.id);
        let nextItems = order.items;
        let nextPaidAmount = order.paidAmount;
        let markPaid = false;
        let allocated = 0;

        if (selected) {
          const selectedIndexes = new Set(selected.map((entry) => entry.index));
          nextItems = order.items.map((item, index) =>
            selectedIndexes.has(index)
              ? { ...item, paid: true, paidAt: now, paidPaymentId: paymentId }
              : item,
          );
          allocated = roundMoney(
            selected.reduce((sum, entry) => sum + entry.gross, 0),
          );
          nextPaidAmount = roundMoney(nextPaidAmount + allocated);
          markPaid =
            nextItems.every((item) => item.canceled || item.paid) ||
            nextPaidAmount >= order.total - 0.009;

          for (const entry of selected) {
            await sql`
              INSERT INTO order_payment_items (payment_id, order_id, item_index, gross_amount)
              VALUES (${paymentId}, ${order.id}, ${entry.index}, ${entry.gross})
            `;
          }
        } else {
          const orderRemaining = Math.max(0, roundMoney(order.total - nextPaidAmount));
          allocated = Math.min(remainingToAllocate, orderRemaining);
          if (allocated <= 0) continue;
          nextPaidAmount = roundMoney(nextPaidAmount + allocated);
          markPaid = nextPaidAmount >= order.total - 0.009;
          if (markPaid) {
            nextItems = order.items.map((item) =>
              item.canceled ? item : { ...item, paid: true, paidAt: now, paidPaymentId: paymentId },
            );
          }
          await sql`
            INSERT INTO order_payment_items (payment_id, order_id, item_index, gross_amount)
            VALUES (${paymentId}, ${order.id}, -1, ${allocated})
          `;
        }

        if (markPaid) {
          nextPaidAmount = order.total;
          nextItems = nextItems.map((item) =>
            item.canceled ? item : { ...item, paid: true, paidAt: now, paidPaymentId: paymentId },
          );
        }

        if (allocated > 0) {
          remainingToAllocate = roundMoney(remainingToAllocate - allocated);
          updates.set(order.id, { items: nextItems, paidAmount: nextPaidAmount, markPaid });
        }
      }

      if (remainingToAllocate > 0.009) {
        throw new PaymentError('No se pudo distribuir el importe sobre la cuenta.');
      }

      for (const [id, update] of updates) {
        await sql`
          UPDATE orders
          SET items = ${JSON.stringify(update.items)},
              paid_amount = ${update.paidAmount},
              paid_at = ${update.markPaid ? now : null},
              payment_method = ${update.markPaid ? input.method : null},
              paid_by = ${update.markPaid ? input.paidBy : null},
              paid_by_name = ${update.markPaid ? input.paidByName : null},
              cash_session_id = ${update.markPaid ? input.cashSessionId : null},
              updated_at = ${now}
          WHERE id = ${id} AND user_id = ${input.userId}
        `;
      }

      const remainingAfter = await this.getRemaining(sql, input.userId, input.target);
      const closed = remainingAfter <= 0.009;

      if (closed && input.target.kind === 'table') {
        await sql`
          UPDATE tables
          SET status = 'available', updated_at = ${now}
          WHERE id = ${input.target.tableId} AND user_id = ${input.userId}
        `;
      }

      return {
        payment: mapPayment(inserted[0] as PaymentRow),
        remaining: Math.max(0, remainingAfter),
        closed,
      };
    });
  }

  /* Movimientos del turno: cobros emitidos y devoluciones imputadas. */
  async listSession(userId: string, sessionId: string): Promise<PaymentRecord[]> {
    const sql = getSql();
    const rows = await sql`
      SELECT * FROM order_payments
      WHERE user_id = ${userId}
        AND (cash_session_id = ${sessionId} OR refund_session_id = ${sessionId})
      ORDER BY created_at DESC
      LIMIT 100
    `;
    return (rows as PaymentRow[]).map(mapPayment);
  }

  /* Anula un cobro completo: revierte ítems/pedidos, reabre la mesa y deja
     motivo + actor + caja de devolución. No borra el pago original. */
  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentResult> {
    const reason = input.reason.trim().slice(0, 300);
    if (!reason) {
      throw new PaymentError('Indicá el motivo de la devolución.');
    }

    return withTransaction(async (sql) => {
      const paymentRows = await sql`
        SELECT * FROM order_payments
        WHERE id = ${input.paymentId} AND user_id = ${input.userId}
        FOR UPDATE
      `;
      if (paymentRows.length === 0) {
        throw new PaymentError('Pago no encontrado.', 404);
      }
      const payment = mapPayment(paymentRows[0] as PaymentRow);
      if (payment.refundedAt) {
        throw new PaymentError('El pago ya fue anulado.', 409);
      }

      const orderRows = await sql<{
        id: string;
        items: OrderItem[] | string | null;
        total: string | number;
        paid_amount: string | number | null;
        paid_at: string | null;
        payment_method: string | null;
        paid_by: string | null;
        paid_by_name: string | null;
        cash_session_id: string | null;
        table_id: string | null;
      }>`
        SELECT o.id, o.items, o.total, o.paid_amount, o.paid_at, o.payment_method,
               o.paid_by, o.paid_by_name, o.cash_session_id, o.table_id
        FROM orders o
        WHERE o.user_id = ${input.userId}
          AND (
            o.id = ${payment.orderId}
            OR o.id IN (
              SELECT order_id FROM order_payment_items WHERE payment_id = ${payment.id}
            )
          )
        FOR UPDATE
      `;

      const allocations = await sql<{
        order_id: string;
        item_index: number;
        gross_amount: string | number;
      }>`
        SELECT order_id, item_index, gross_amount
        FROM order_payment_items
        WHERE payment_id = ${payment.id}
      `;

      const allocationByOrder = new Map<
        string,
        { amount: number; indexes: Set<number> }
      >();
      for (const allocation of allocations) {
        const current = allocationByOrder.get(allocation.order_id) ?? {
          amount: 0,
          indexes: new Set<number>(),
        };
        current.amount = roundMoney(current.amount + numeric(allocation.gross_amount));
        if (Number(allocation.item_index) >= 0) {
          current.indexes.add(Number(allocation.item_index));
        }
        allocationByOrder.set(allocation.order_id, current);
      }

      const now = new Date().toISOString();
      const reopenedOrders: string[] = [];

      for (const row of orderRows) {
        const items = parseItems(row.items);
        const paidBefore = numeric(row.paid_amount);
        const allocation = allocationByOrder.get(row.id);
        /* Históricos: el backfill no creó filas de detalle por ítem. */
        const allocated = allocation
          ? allocation.amount
          : row.id === payment.orderId
            ? Math.min(payment.appliedAmount, paidBefore)
            : 0;
        if (allocated <= 0 && row.id !== payment.orderId) continue;

        const indexes = allocation?.indexes ?? new Set<number>();
        const nextItems = items.map((item, index) => {
          const wasPaidByThisPayment =
            item.paidPaymentId === payment.id ||
            (indexes.size > 0 && indexes.has(index));
          if (!wasPaidByThisPayment) return item;
          return { ...item, paid: false, paidAt: undefined, paidPaymentId: undefined };
        });

        const nextPaidAmount = Math.max(0, roundMoney(paidBefore - allocated));
        const fullyPaid = nextPaidAmount >= numeric(row.total) - 0.009;
        if (!fullyPaid) reopenedOrders.push(row.id);

        await sql`
          UPDATE orders
          SET items = ${JSON.stringify(nextItems)},
              paid_amount = ${nextPaidAmount},
              paid_at = ${fullyPaid ? row.paid_at : null},
              payment_method = ${fullyPaid ? row.payment_method : null},
              paid_by = ${fullyPaid ? row.paid_by : null},
              paid_by_name = ${fullyPaid ? row.paid_by_name : null},
              cash_session_id = ${fullyPaid ? row.cash_session_id : null},
              updated_at = ${now}
          WHERE id = ${row.id} AND user_id = ${input.userId}
        `;
      }

      if (payment.tableId && reopenedOrders.length > 0) {
        await sql`
          UPDATE tables
          SET status = 'occupied', updated_at = ${now}
          WHERE id = ${payment.tableId} AND user_id = ${input.userId}
            AND status IN ('available', 'paid')
        `;
      }

      const updated = await sql`
        UPDATE order_payments
        SET refunded_at = ${now},
            refunded_by = ${input.actor.id},
            refunded_by_name = ${input.actor.name},
            refund_reason = ${reason},
            refund_session_id = ${input.cashSessionId}
        WHERE id = ${payment.id} AND user_id = ${input.userId}
        RETURNING *
      `;

      return {
        payment: mapPayment(updated[0] as PaymentRow),
        reopenedOrders,
        tableId: payment.tableId,
      };
    });
  }
}

export const paymentStore = new PaymentStore();
