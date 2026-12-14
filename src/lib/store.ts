import { getSql, type Sql } from '@/lib/db';
import { Order, CreateOrderInput, OrderStatus, OrderItem, PaymentMethod } from '@/types/order';
import { cancelOrderItem, getOrderItemGross } from '@/lib/order-items';

type OrderRow = {
  id: string;
  user_id: string;
  customer_name: string;
  table_number: number | null;
  items: OrderItem[];
  total: number | string;
  status: string;
  created_at: string;
  updated_at: string;
  processing_at: string | null;
  finished_at: string | null;
  paid_at: string | null;
  paid_amount: string | number | null;
  created_by: string | null;
  created_by_name: string | null;
  started_by: string | null;
  started_by_name: string | null;
  finished_by: string | null;
  finished_by_name: string | null;
  canceled_at: string | null;
  canceled_by: string | null;
  canceled_by_name: string | null;
  cancel_reason: string | null;
  source: string | null;
  notes: string | null;
  zone: string | null;
  table_id: string | null;
  display_number: number | null;
  client_order_id: string | null;
  payment_method: string | null;
  paid_by: string | null;
  paid_by_name: string | null;
  cash_session_id: string | null;
};

function mapRowToOrder(row: OrderRow): Order {
  return {
    id: row.id,
    userId: row.user_id,
    customerName: row.customer_name,
    tableNumber: row.table_number ?? undefined,
    tableId: row.table_id ?? undefined,
    displayNumber: row.display_number ?? undefined,
    clientOrderId: row.client_order_id ?? undefined,
    paymentMethod: (row.payment_method as Order['paymentMethod']) ?? undefined,
    paidBy: row.paid_by ?? undefined,
    paidByName: row.paid_by_name ?? undefined,
    cashSessionId: row.cash_session_id ?? undefined,
    items: row.items,
    total: typeof row.total === 'string' ? Number.parseFloat(row.total) || 0 : Number(row.total) || 0,
    status: row.status as OrderStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    processingAt: row.processing_at ?? undefined,
    finishedAt: row.finished_at ?? undefined,
    paidAt: row.paid_at ?? undefined,
    paidAmount:
      row.paid_amount === null || row.paid_amount === undefined
        ? undefined
        : Number(row.paid_amount) || 0,
    createdBy: row.created_by ?? undefined,
    createdByName: row.created_by_name ?? undefined,
    startedBy: row.started_by ?? undefined,
    startedByName: row.started_by_name ?? undefined,
    finishedBy: row.finished_by ?? undefined,
    finishedByName: row.finished_by_name ?? undefined,
    canceledAt: row.canceled_at ?? undefined,
    canceledBy: row.canceled_by ?? undefined,
    canceledByName: row.canceled_by_name ?? undefined,
    cancelReason: row.cancel_reason ?? undefined,
    source: row.source ?? undefined,
    notes: row.notes ?? undefined,
    zone: row.zone ?? undefined,
  };
}

/* IDs legibles pero no secuenciales ni enumerables entre tenants.
   Los ORD-0001 históricos siguen válidos; solo cambia la generación nueva. */
export function buildOrderId(): string {
  const time = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0');
  return `ORD-${time}-${rand}`;
}

class OrderStore {
  async create(input: CreateOrderInput, db?: Sql): Promise<Order> {
    const sql = db ?? getSql();

    const now = new Date().toISOString();
    const numberRows = await sql`SELECT nextval('order_counter_seq')::int AS display_number`;
    const displayNumber = Number((numberRows[0] as { display_number: number }).display_number);

    const order: Order = {
      id: '',
      userId: input.userId,
      customerName: input.customerName,
      tableNumber: input.tableNumber,
      tableId: input.tableId,
      displayNumber,
      clientOrderId: input.clientOrderId,
      items: input.items,
      total: input.total,
      status: 'received',
      createdAt: now,
      updatedAt: now,
      source: input.source,
      notes: input.notes,
      zone: input.zone,
      createdBy: input.createdBy,
      createdByName: input.createdByName,
    };

    // Reintento ante colisión improbable de id aleatorio (unique violation 23505).
    for (let attempt = 0; attempt < 3; attempt += 1) {
      order.id = buildOrderId();
      try {
        await sql`
          INSERT INTO orders (
            id, user_id, customer_name, table_number, table_id, display_number,
            client_order_id, items, total, status, created_at, updated_at,
            source, notes, zone, created_by, created_by_name
          ) VALUES (
            ${order.id}, ${order.userId}, ${order.customerName},
            ${order.tableNumber ?? null}, ${order.tableId ?? null}, ${order.displayNumber},
            ${order.clientOrderId ?? null}, ${JSON.stringify(order.items)}, ${order.total},
            ${order.status}, ${order.createdAt}, ${order.updatedAt},
            ${order.source ?? null}, ${order.notes ?? null}, ${order.zone ?? null},
            ${order.createdBy ?? null}, ${order.createdByName ?? null}
          )
        `;
        return order;
      } catch (error) {
        const code = (error as { code?: string })?.code;
        if (code !== '23505' || attempt === 2) throw error;
      }
    }

    throw new Error('No se pudo generar un id de orden único');
  }

  async getByClientOrderId(userId: string, clientOrderId: string): Promise<Order | undefined> {
    const sql = getSql();
    const rows = await sql`
      SELECT * FROM orders
      WHERE user_id = ${userId} AND client_order_id = ${clientOrderId}
      LIMIT 1
    `;
    if (rows.length === 0) return undefined;
    return mapRowToOrder(rows[0] as OrderRow);
  }

  /* activeOnly: solo lo que la operación necesita (activas + impagas + últimas 24h),
     para no arrastrar todo el histórico en cada polling de cocina/caja. */
  async getAll(userId: string, options: { activeOnly?: boolean } = {}): Promise<Order[]> {
    const sql = getSql();
    if (!userId) throw new Error('userId is required');

    let rows;    if (options.activeOnly) {
      rows = await sql`
        SELECT * FROM orders
        WHERE user_id = ${userId}
          AND (
            (status != 'canceled' AND (paid_at IS NULL OR created_at >= NOW() - INTERVAL '24 hours'))
            OR (status = 'canceled' AND created_at >= NOW() - INTERVAL '24 hours')
          )
        ORDER BY created_at DESC
      `;
    } else {
      rows = await sql`
        SELECT * FROM orders
        WHERE user_id = ${userId}
        ORDER BY created_at DESC
      `;
    }

    return (rows as OrderRow[]).map(mapRowToOrder);
  }

  /* Popularidad de platos: agregada en SQL (jsonb) sin traer las órdenes a memoria.
     Prioriza el id del plato (órdenes nuevas) con fallback por nombre (histórico). */
  async getItemCounts(userId: string): Promise<{
    byMenuItemId: Map<string, number>;
    byName: Map<string, number>;
  }> {
    const sql = getSql();

    const [idRows, nameRows] = await Promise.all([
      sql`
        SELECT elem->>'menuItemId' AS item_id,
               SUM(CASE WHEN (elem->>'quantity') ~ '^[0-9]+$' THEN (elem->>'quantity')::int ELSE 1 END) AS qty
        FROM orders, jsonb_array_elements(items) AS elem
        WHERE user_id = ${userId}
          AND status != 'canceled'
          AND jsonb_typeof(items) = 'array'
          AND elem->>'menuItemId' IS NOT NULL
          AND (elem->>'canceled') IS DISTINCT FROM 'true'
        GROUP BY 1
      `,
      sql`
        SELECT lower(btrim(elem->>'name')) AS name,
               SUM(CASE WHEN (elem->>'quantity') ~ '^[0-9]+$' THEN (elem->>'quantity')::int ELSE 1 END) AS qty
        FROM orders, jsonb_array_elements(items) AS elem
        WHERE user_id = ${userId}
          AND status != 'canceled'
          AND jsonb_typeof(items) = 'array'
          AND elem->>'name' IS NOT NULL
          AND (elem->>'canceled') IS DISTINCT FROM 'true'
        GROUP BY 1
      `,
    ]);

    const byMenuItemId = new Map<string, number>();
    for (const row of idRows as { item_id: string; qty: string | number }[]) {
      byMenuItemId.set(row.item_id, Math.max(0, Number(row.qty) || 0));
    }

    const byName = new Map<string, number>();
    for (const row of nameRows as { name: string; qty: string | number }[]) {
      byName.set(row.name, Math.max(0, Number(row.qty) || 0));
    }

    return { byMenuItemId, byName };
  }

  /* Versión de las órdenes (count + último update) para ETag/304 del polling. */
  async getVersion(userId: string): Promise<string> {
    const sql = getSql();
    const rows = await sql`
      SELECT count(*)::int AS count, COALESCE(max(updated_at)::text, '') AS last
      FROM orders WHERE user_id = ${userId}
    `;
    const row = rows[0] as { count: number; last: string };
    return `${row.count}-${row.last}`;
  }

  async getById(id: string, userId?: string): Promise<Order | undefined> {
    const sql = getSql();

    const rows =
      userId !== undefined
        ? await sql`
      SELECT * FROM orders WHERE id = ${id} AND user_id = ${userId}
    `
        : await sql`
      SELECT * FROM orders WHERE id = ${id}
    `;

    if (rows.length === 0) return undefined;
    return mapRowToOrder(rows[0] as OrderRow);
  }

  async updateStatus(
    id: string,
    status: OrderStatus,
    userId?: string,
    actor?: { id: string; name: string | null },
    reason?: string,
    db?: Sql,
  ): Promise<Order | undefined> {
    const sql = db ?? getSql();

    /* Dentro de una transacción bloqueamos la fila: evita cancelar dos veces
       y reponer stock duplicado con requests concurrentes. */
    let order: Order | undefined;
    if (db) {
      const locked =
        userId !== undefined
          ? await sql`
            SELECT * FROM orders WHERE id = ${id} AND user_id = ${userId} FOR UPDATE
          `
          : await sql`
            SELECT * FROM orders WHERE id = ${id} FOR UPDATE
          `;
      order = locked.length > 0 ? mapRowToOrder(locked[0] as OrderRow) : undefined;
    } else {
      order = await this.getById(id, userId);
    }
    if (!order) return undefined;

    const now = new Date().toISOString();

    let processingAt = order.processingAt ?? null;
    let finishedAt = order.finishedAt ?? null;
    let startedBy = order.startedBy ?? null;
    let startedByName = order.startedByName ?? null;
    let finishedBy = order.finishedBy ?? null;
    let finishedByName = order.finishedByName ?? null;
    let canceledAt = order.canceledAt ?? null;
    let canceledBy = order.canceledBy ?? null;
    let canceledByName = order.canceledByName ?? null;
    let cancelReason = order.cancelReason ?? null;

    if (status === 'processing' && !processingAt) {
      processingAt = now;
      if (actor) {
        startedBy = actor.id;
        startedByName = actor.name;
      }
    }
    if (status === 'finished' && !finishedAt) {
      finishedAt = now;
      if (actor) {
        finishedBy = actor.id;
        finishedByName = actor.name;
      }
    }
    if (status === 'canceled' && !canceledAt) {
      canceledAt = now;
      if (actor) {
        canceledBy = actor.id;
        canceledByName = actor.name;
      }
      cancelReason = reason?.trim().slice(0, 300) || null;
    }

    const rows =
      userId !== undefined
        ? await sql`
      UPDATE orders
      SET status = ${status},
          updated_at = ${now},
          processing_at = ${processingAt},
          finished_at = ${finishedAt},
          started_by = ${startedBy},
          started_by_name = ${startedByName},
          finished_by = ${finishedBy},
          finished_by_name = ${finishedByName},
          canceled_at = ${canceledAt},
          canceled_by = ${canceledBy},
          canceled_by_name = ${canceledByName},
          cancel_reason = ${cancelReason}
      WHERE id = ${id} AND user_id = ${userId}
      RETURNING *
    `
        : await sql`
      UPDATE orders
      SET status = ${status},
          updated_at = ${now},
          processing_at = ${processingAt},
          finished_at = ${finishedAt},
          started_by = ${startedBy},
          started_by_name = ${startedByName},
          finished_by = ${finishedBy},
          finished_by_name = ${finishedByName},
          canceled_at = ${canceledAt},
          canceled_by = ${canceledBy},
          canceled_by_name = ${canceledByName},
          cancel_reason = ${cancelReason}
      WHERE id = ${id}
      RETURNING *
    `;

    return rows.length > 0 ? mapRowToOrder(rows[0] as OrderRow) : undefined;
  }

  async markOrderPaid(
    id: string,
    userId: string,
    options: {
      paymentMethod?: PaymentMethod;
      paidBy?: string | null;
      paidByName?: string | null;
      cashSessionId?: string | null;
    },
  ): Promise<Order | undefined> {
    const sql = getSql();
    const now = new Date().toISOString();
    const rows = await sql`
      UPDATE orders
      SET paid_at = ${now}, updated_at = ${now},
          payment_method = ${options.paymentMethod ?? null},
          paid_by = ${options.paidBy ?? null},
          paid_by_name = ${options.paidByName ?? null},
          cash_session_id = ${options.cashSessionId ?? null}
      WHERE id = ${id} AND user_id = ${userId}
        AND status != 'canceled' AND paid_at IS NULL
      RETURNING *
    `;
    if (rows.length > 0) return mapRowToOrder(rows[0] as OrderRow);

    const existing = await this.getById(id, userId);
    return existing?.paidAt ? existing : undefined;
  }

  async updateItemDelivery(
    id: string,
    itemIndex: number,
    delivered: boolean,
    userId?: string,
  ): Promise<Order | undefined> {
    const sql = getSql();

    const order = await this.getById(id, userId);
    if (!order || !order.items[itemIndex]) return undefined;
    
    const updatedItems = order.items.map((item, idx) =>
      idx === itemIndex ? { ...item, delivered } : item
    );
    
    const now = new Date().toISOString();

    const rows =
      userId !== undefined
        ? await sql`
      UPDATE orders
      SET items = ${JSON.stringify(updatedItems)},
          updated_at = ${now}
      WHERE id = ${id} AND user_id = ${userId}
      RETURNING *
    `
        : await sql`
      UPDATE orders
      SET items = ${JSON.stringify(updatedItems)},
          updated_at = ${now}
      WHERE id = ${id}
      RETURNING *
    `;

    return rows.length > 0 ? mapRowToOrder(rows[0] as OrderRow) : undefined;
  }

  /* Cancela un ítem puntual. Se bloquea si la cuenta ya tiene pagos: en ese
     caso hace falta una devolución, que se maneja aparte. */
  async cancelItem(
    id: string,
    itemIndex: number,
    userId: string,
    actor: { id: string; name: string | null },
    reason: string,
    db?: Sql,
  ): Promise<
    | { ok: true; order: Order; canceledItem: OrderItem; allCanceled: boolean }
    | { ok: false; error: string; status: number }
  > {
    const sql = db ?? getSql();

    const rows = await sql`
      SELECT * FROM orders
      WHERE id = ${id} AND user_id = ${userId}
      FOR UPDATE
    `;
    if (rows.length === 0) {
      return { ok: false, error: 'Order not found', status: 404 };
    }

    const order = mapRowToOrder(rows[0] as OrderRow);
    if (order.status === 'canceled') {
      return { ok: false, error: 'El pedido ya está cancelado.', status: 409 };
    }
    if (order.paidAt) {
      return {
        ok: false,
        error: 'El pedido ya está cobrado. Hace falta una devolución.',
        status: 409,
      };
    }
    if ((order.paidAmount ?? 0) > 0 || order.items.some((item) => item.paid)) {
      return {
        ok: false,
        error: 'La cuenta tiene pagos parciales. Anulá el cobro antes de cancelar ítems.',
        status: 409,
      };
    }

    const result = cancelOrderItem({
      items: order.items,
      index: itemIndex,
      actor,
      reason,
    });
    if (!result.ok) {
      return { ok: false, error: result.error, status: 409 };
    }

    const now = new Date().toISOString();
    /* Si se cancela todo, conservamos el total original para que el reporte
       de cancelaciones no muestre $0. La orden queda fuera de la cuenta. */
    const nextTotal = result.allCanceled
      ? order.total
      : Math.max(0, Math.round((order.total - getOrderItemGross(result.canceledItem)) * 100) / 100);
    const nextStatus = result.allCanceled ? 'canceled' : order.status;
    const canceledAt = result.allCanceled ? now : order.canceledAt ?? null;
    const canceledBy = result.allCanceled ? actor.id : order.canceledBy ?? null;
    const canceledByName = result.allCanceled ? actor.name : order.canceledByName ?? null;
    const cancelReason = result.allCanceled
      ? `Cancelación de ítems: ${reason.trim().slice(0, 280)}`
      : order.cancelReason ?? null;

    const updated = await sql`
      UPDATE orders
      SET items = ${JSON.stringify(result.items)},
          total = ${nextTotal},
          status = ${nextStatus},
          updated_at = ${now},
          canceled_at = ${canceledAt},
          canceled_by = ${canceledBy},
          canceled_by_name = ${canceledByName},
          cancel_reason = ${cancelReason}
      WHERE id = ${id} AND user_id = ${userId}
      RETURNING *
    `;
    if (updated.length === 0) {
      return { ok: false, error: 'Order not found', status: 404 };
    }

    return {
      ok: true,
      order: mapRowToOrder(updated[0] as OrderRow),
      canceledItem: result.canceledItem,
      allCanceled: result.allCanceled,
    };
  }

  async closeTableAccount(
    userId: string,
    tableNumber: number,
    zone?: string,
    options: {
      tableId?: string;
      paymentMethod?: PaymentMethod;
      paidBy?: string | null;
      paidByName?: string | null;
      cashSessionId?: string | null;
    } = {},
  ): Promise<number> {
    const sql = getSql();
    const now = new Date().toISOString();
    const paymentMethod = options.paymentMethod ?? null;
    const paidBy = options.paidBy ?? null;
    const paidByName = options.paidByName ?? null;
    const cashSessionId = options.cashSessionId ?? null;

    if (options.tableId) {
      const rows = await sql`
        UPDATE orders
        SET paid_at = ${now}, updated_at = ${now},
            payment_method = ${paymentMethod},
            paid_by = ${paidBy}, paid_by_name = ${paidByName},
            cash_session_id = ${cashSessionId}
        WHERE user_id = ${userId} AND table_id = ${options.tableId}
          AND status != 'canceled' AND paid_at IS NULL
        RETURNING id
      `;
      return rows.length;
    }

    if (zone) {
      const rows = await sql`
        UPDATE orders
        SET paid_at = ${now}, updated_at = ${now},
            payment_method = ${paymentMethod},
            paid_by = ${paidBy}, paid_by_name = ${paidByName},
            cash_session_id = ${cashSessionId}
        WHERE user_id = ${userId} AND table_number = ${tableNumber} AND zone = ${zone}
          AND status != 'canceled' AND paid_at IS NULL
        RETURNING id
      `;
      return rows.length;
    }

    const rows = await sql`
      UPDATE orders
      SET paid_at = ${now}, updated_at = ${now},
          payment_method = ${paymentMethod},
          paid_by = ${paidBy}, paid_by_name = ${paidByName},
          cash_session_id = ${cashSessionId}
      WHERE user_id = ${userId} AND table_number = ${tableNumber}
        AND status != 'canceled' AND paid_at IS NULL
      RETURNING id
    `;
    return rows.length;
  }

  /* ¿Queda alguna cuenta abierta (no cancelada, sin cobrar) para la mesa? */
  async hasOpenOrders(
    userId: string,
    table: { id?: string; number: number; zone?: string | null },
  ): Promise<boolean> {
    const sql = getSql();

    if (table.id) {
      const targetZone = table.zone ?? null;
      const rows = await sql`
        SELECT 1 FROM orders
        WHERE user_id = ${userId}
          AND status != 'canceled'
          AND paid_at IS NULL
          AND (
            table_id = ${table.id}
            OR (
              table_id IS NULL
              AND table_number = ${table.number}
              AND (${targetZone}::text IS NULL OR zone = ${targetZone} OR zone IS NULL)
            )
          )
        LIMIT 1
      `;
      return rows.length > 0;
    }

    const targetZone = table.zone ?? null;
    const rows = await sql`
      SELECT 1 FROM orders
      WHERE user_id = ${userId}
        AND table_number = ${table.number}
        AND status != 'canceled'
        AND paid_at IS NULL
        AND (${targetZone}::text IS NULL OR zone = ${targetZone} OR zone IS NULL)
      LIMIT 1
    `;
    return rows.length > 0;
  }
}

export const orderStore = new OrderStore();
