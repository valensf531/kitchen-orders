import { getSql } from '@/lib/db';
import { isPaymentMethod } from '@/lib/payments';
import type { PaymentMethod } from '@/types/order';

export interface StatsSummary {
  orders: number;
  canceled: number;
  revenue: number;
  collected: number;
  refunds: number;
  pending: number;
  averageTicket: number;
  discounts: number;
  tips: number;
}

export interface ProductSaleRow {
  key: string;
  name: string;
  units: number;
  revenue: number;
}

export interface DaySaleRow {
  day: string;
  orders: number;
  revenue: number;
  collected: number;
}

export interface HourSaleRow {
  hour: number;
  orders: number;
  revenue: number;
}

export interface GroupSaleRow {
  label: string;
  orders: number;
  revenue: number;
}

export interface TableSaleRow {
  zone: string;
  table: number;
  orders: number;
  revenue: number;
  avgSeconds: number | null;
}

export interface PaymentMethodRow {
  method: PaymentMethod;
  orders: number;
  total: number;
}

export interface CancellationReasonRow {
  reason: string;
  orders: number;
  amount: number;
}

export interface StageStats {
  count: number;
  avg: number;
  median: number;
  p90: number;
  max: number;
}

export interface StageTimings {
  wait: StageStats;
  prep: StageStats;
  close: StageStats;
  totalPrep: StageStats;
  fullCycle: StageStats;
}

export interface ProductPrepRow {
  key: string;
  name: string;
  orders: number;
  avgSeconds: number;
}

export interface WorkerActivityRow {
  id: string;
  name: string | null;
  createdOrders: number;
  startedOrders: number;
  finishedOrders: number;
  paidOrders: number;
  canceledOrders: number;
  collected: number;
  canceledAmount: number;
  averageTicket: number;
  avgPrepSeconds: number | null;
  lastActivityAt: string | null;
}

const numeric = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/*
 * Estadísticas del negocio: todas las agregaciones se hacen en SQL
 * (nunca se traen las órdenes a memoria). Se filtra siempre por
 * user_id + rango de created_at usando el índice (user_id, created_at DESC).
 */
class StatsStore {
  /* Resumen del período: ventas (no canceladas), cobrado, pedidos y ticket promedio. */
  async getSummary(userId: string, from: string, to: string): Promise<StatsSummary> {
    const sql = getSql();

    /* Ventas por fecha de creación; cobros por fecha de pago. Un pedido
       abierto antes de medianoche y cobrado después cae en el día correcto. */
    const rows = await sql`
      SELECT
        (SELECT count(*)::int FROM orders
          WHERE user_id = ${userId} AND status != 'canceled'
            AND created_at >= ${from} AND created_at < ${to}) AS orders,
        (SELECT count(*)::int FROM orders
          WHERE user_id = ${userId} AND status = 'canceled'
            AND created_at >= ${from} AND created_at < ${to}) AS canceled,
        (SELECT COALESCE(sum(total), 0) FROM orders
          WHERE user_id = ${userId} AND status != 'canceled'
            AND created_at >= ${from} AND created_at < ${to}) AS revenue,
        (SELECT COALESCE(sum(total_charged), 0) FROM order_payments
          WHERE user_id = ${userId}
            AND created_at >= ${from} AND created_at < ${to}) AS collected,
        (SELECT COALESCE(sum(total_charged), 0) FROM order_payments
          WHERE user_id = ${userId}
            AND refunded_at >= ${from} AND refunded_at < ${to}) AS refunds,
        (SELECT COALESCE(sum(GREATEST(0, total - paid_amount)), 0) FROM orders
          WHERE user_id = ${userId} AND status != 'canceled'
            AND paid_at IS NULL
            AND created_at >= ${from} AND created_at < ${to}) AS pending,
        (SELECT COALESCE(avg(total), 0) FROM orders
          WHERE user_id = ${userId} AND status != 'canceled'
            AND created_at >= ${from} AND created_at < ${to}) AS average_ticket,
        (SELECT COALESCE(sum(discount_amount), 0) FROM order_payments
          WHERE user_id = ${userId}
            AND created_at >= ${from} AND created_at < ${to}) AS discounts,
        (SELECT COALESCE(sum(tip_amount), 0) FROM order_payments
          WHERE user_id = ${userId}
            AND created_at >= ${from} AND created_at < ${to}) AS tips
    `;
    const row = (rows[0] ?? {}) as Record<string, string | number>;

    return {
      orders: numeric(row.orders),
      canceled: numeric(row.canceled),
      revenue: numeric(row.revenue),
      collected: numeric(row.collected) - numeric(row.refunds),
      refunds: numeric(row.refunds),
      pending: numeric(row.pending),
      averageTicket: numeric(row.average_ticket),
      discounts: numeric(row.discounts),
      tips: numeric(row.tips),
    };
  }

  /* Unidades e ingresos por producto (agregando el jsonb de items). */
  async getProductSales(userId: string, from: string, to: string): Promise<ProductSaleRow[]> {
    const sql = getSql();

    const rows = await sql`
      SELECT
        COALESCE(NULLIF(elem->>'menuItemId', ''), lower(btrim(elem->>'name'))) AS product_key,
        max(elem->>'name') AS display_name,
        SUM(CASE WHEN (elem->>'quantity') ~ '^[0-9]+$' THEN (elem->>'quantity')::int ELSE 1 END)::int AS units,
        COALESCE(SUM(
          CASE WHEN (elem->>'quantity') ~ '^[0-9]+$' THEN (elem->>'quantity')::int ELSE 1 END *
          CASE WHEN (elem->>'price') ~ '^[0-9]+(\.[0-9]+)?$' THEN (elem->>'price')::numeric ELSE 0 END
        ), 0) AS revenue
      FROM orders, jsonb_array_elements(items) AS elem
      WHERE user_id = ${userId}
        AND status != 'canceled'
        AND created_at >= ${from} AND created_at < ${to}
        AND jsonb_typeof(items) = 'array'
        AND (elem->>'canceled') IS DISTINCT FROM 'true'
      GROUP BY 1
    `;

    return (rows as { product_key: string; display_name: string | null; units: string | number; revenue: string | number }[]).map((row) => ({
      key: row.product_key,
      name: row.display_name ?? row.product_key,
      units: numeric(row.units),
      revenue: numeric(row.revenue),
    }));
  }

  /* Ventas por día (en la zona horaria del restaurante). Incluye los días
     sin movimiento con cero para que el gráfico no saltee fechas. */
  async getSalesByDay(
    userId: string,
    from: string,
    to: string,
    tz: string,
  ): Promise<DaySaleRow[]> {
    const sql = getSql();

    const rows = await sql`
      WITH days AS (
        SELECT generate_series(
          date_trunc('day', ${from}::timestamptz AT TIME ZONE ${tz}),
          date_trunc('day', ${to}::timestamptz AT TIME ZONE ${tz}),
          interval '1 day'
        )::date AS day
      ),
      sales AS (
        SELECT (created_at AT TIME ZONE ${tz})::date AS day,
               count(*)::int AS orders,
               COALESCE(sum(total), 0) AS revenue
        FROM orders
        WHERE user_id = ${userId}
          AND status != 'canceled'
          AND created_at >= ${from} AND created_at < ${to}
        GROUP BY 1
      ),
      collected AS (
        SELECT day, COALESCE(sum(amount), 0) AS collected
        FROM (
          SELECT (created_at AT TIME ZONE ${tz})::date AS day,
                 total_charged AS amount
          FROM order_payments
          WHERE user_id = ${userId}
            AND created_at >= ${from} AND created_at < ${to}
          UNION ALL
          SELECT (refunded_at AT TIME ZONE ${tz})::date AS day,
                 -total_charged AS amount
          FROM order_payments
          WHERE user_id = ${userId}
            AND refunded_at >= ${from} AND refunded_at < ${to}
        ) movements
        GROUP BY day
      )
      SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
             COALESCE(s.orders, 0)::int AS orders,
             COALESCE(s.revenue, 0) AS revenue,
             COALESCE(c.collected, 0) AS collected
      FROM days d
      LEFT JOIN sales s ON s.day = d.day
      LEFT JOIN collected c ON c.day = d.day
      ORDER BY d.day
    `;

    return (rows as {
      day: string;
      orders: string | number;
      revenue: string | number;
      collected: string | number;
    }[]).map((row) => ({
      day: row.day,
      orders: numeric(row.orders),
      revenue: numeric(row.revenue),
      collected: numeric(row.collected),
    }));
  }

  /* Ventas por hora del día (para detectar horas pico). */
  async getSalesByHour(
    userId: string,
    from: string,
    to: string,
    tz: string,
  ): Promise<HourSaleRow[]> {
    const sql = getSql();

    const rows = await sql`
      SELECT
        (extract(hour FROM created_at AT TIME ZONE ${tz}))::int AS hour,
        count(*)::int AS orders,
        COALESCE(sum(total), 0) AS revenue
      FROM orders
      WHERE user_id = ${userId}
        AND status != 'canceled'
        AND created_at >= ${from} AND created_at < ${to}
      GROUP BY 1
      ORDER BY 1
    `;

    return (rows as { hour: string | number; orders: string | number; revenue: string | number }[]).map((row) => ({
      hour: numeric(row.hour),
      orders: numeric(row.orders),
      revenue: numeric(row.revenue),
    }));
  }

  /* Ventas agrupadas por una columna simple (zona o canal de origen). */
  private async getSalesBy(
    userId: string,
    from: string,
    to: string,
    column: 'zone' | 'source',
  ): Promise<GroupSaleRow[]> {
    const sql = getSql();

    const rows =
      column === 'zone'
        ? await sql`
            SELECT COALESCE(NULLIF(zone, ''), 'Sin salón') AS label,
                   count(*)::int AS orders,
                   COALESCE(sum(total), 0) AS revenue
            FROM orders
            WHERE user_id = ${userId}
              AND status != 'canceled'
              AND created_at >= ${from} AND created_at < ${to}
            GROUP BY 1
            ORDER BY revenue DESC
          `
        : await sql`
            SELECT COALESCE(NULLIF(source, ''), 'Sin origen') AS label,
                   count(*)::int AS orders,
                   COALESCE(sum(total), 0) AS revenue
            FROM orders
            WHERE user_id = ${userId}
              AND status != 'canceled'
              AND created_at >= ${from} AND created_at < ${to}
            GROUP BY 1
            ORDER BY revenue DESC
          `;

    return (rows as { label: string; orders: string | number; revenue: string | number }[]).map((row) => ({
      label: row.label,
      orders: numeric(row.orders),
      revenue: numeric(row.revenue),
    }));
  }

  async getSalesByZone(userId: string, from: string, to: string) {
    return this.getSalesBy(userId, from, to, 'zone');
  }

  async getSalesByChannel(userId: string, from: string, to: string) {
    return this.getSalesBy(userId, from, to, 'source');
  }

  /* Cobros del período agrupados por medio de pago (fecha de pago). */
  async getPaymentMethods(
    userId: string,
    from: string,
    to: string,
  ): Promise<PaymentMethodRow[]> {
    const sql = getSql();

    const rows = await sql`
      SELECT method,
             count(*) FILTER (WHERE kind = 'payment')::int AS orders,
             COALESCE(sum(amount), 0) AS total
      FROM (
        SELECT method, total_charged AS amount, 'payment' AS kind
        FROM order_payments
        WHERE user_id = ${userId}
          AND created_at >= ${from} AND created_at < ${to}
        UNION ALL
        SELECT method, -total_charged AS amount, 'refund' AS kind
        FROM order_payments
        WHERE user_id = ${userId}
          AND refunded_at >= ${from} AND refunded_at < ${to}
      ) movements
      GROUP BY method
      ORDER BY total DESC
    `;

    return (rows as { method: string; orders: string | number; total: string | number }[]).map(
      (row) => ({
        method: (isPaymentMethod(row.method) ? row.method : 'other') as PaymentMethod,
        orders: numeric(row.orders),
        total: numeric(row.total),
      }),
    );
  }

  /* Cancelaciones del período con su motivo (los históricos sin motivo
     quedan agrupados como "Sin motivo"). */
  async getCancellationReasons(
    userId: string,
    from: string,
    to: string,
  ): Promise<CancellationReasonRow[]> {
    const sql = getSql();

    const rows = await sql`
      SELECT COALESCE(NULLIF(btrim(cancel_reason), ''), 'Sin motivo') AS reason,
             count(*)::int AS orders,
             COALESCE(sum(total), 0) AS amount
      FROM orders
      WHERE user_id = ${userId}
        AND status = 'canceled'
        AND created_at >= ${from} AND created_at < ${to}
      GROUP BY 1
      ORDER BY orders DESC, amount DESC
      LIMIT 10
    `;

    return (rows as { reason: string; orders: string | number; amount: string | number }[]).map(
      (row) => ({
        reason: row.reason,
        orders: numeric(row.orders),
        amount: numeric(row.amount),
      }),
    );
  }

  /* Uso y facturación por mesa, con la permanencia promedio (creación→cobro). */
  async getTableStats(userId: string, from: string, to: string): Promise<TableSaleRow[]> {
    const sql = getSql();

    const rows = await sql`
      SELECT
        COALESCE(NULLIF(zone, ''), 'Sin salón') AS zone,
        table_number AS table,
        count(*)::int AS orders,
        COALESCE(sum(total), 0) AS revenue,
        avg(EXTRACT(epoch FROM (paid_at - created_at))) AS avg_seconds
      FROM orders
      WHERE user_id = ${userId}
        AND status != 'canceled'
        AND table_number IS NOT NULL
        AND created_at >= ${from} AND created_at < ${to}
      GROUP BY 1, 2
      ORDER BY revenue DESC
    `;

    return (rows as {
      zone: string;
      table: string | number;
      orders: string | number;
      revenue: string | number;
      avg_seconds: string | number | null;
    }[]).map((row) => ({
      zone: row.zone,
      table: numeric(row.table),
      orders: numeric(row.orders),
      revenue: numeric(row.revenue),
      avgSeconds: row.avg_seconds === null ? null : numeric(row.avg_seconds),
    }));
  }

  /*
   * Tiempos por etapa (segundos): espera (creación→en preparación),
   * preparación (→terminado), cierre (→cobrado), total de preparación
   * y ciclo completo de mesa. Promedio, mediana, P90 y máximo.
   */
  async getStageTimings(userId: string, from: string, to: string): Promise<StageTimings> {
    const sql = getSql();

    const rows = await sql`
      SELECT
        count(*) FILTER (WHERE processing_at IS NOT NULL)::int AS wait_count,
        COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(epoch FROM (processing_at - created_at))), 0) AS wait_median,
        COALESCE(percentile_cont(0.9) WITHIN GROUP (ORDER BY EXTRACT(epoch FROM (processing_at - created_at))), 0) AS wait_p90,
        COALESCE(avg(EXTRACT(epoch FROM (processing_at - created_at))), 0) AS wait_avg,
        COALESCE(max(EXTRACT(epoch FROM (processing_at - created_at))), 0) AS wait_max,

        count(*) FILTER (WHERE finished_at IS NOT NULL AND processing_at IS NOT NULL)::int AS prep_count,
        COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(epoch FROM (finished_at - processing_at))), 0) AS prep_median,
        COALESCE(percentile_cont(0.9) WITHIN GROUP (ORDER BY EXTRACT(epoch FROM (finished_at - processing_at))), 0) AS prep_p90,
        COALESCE(avg(EXTRACT(epoch FROM (finished_at - processing_at))), 0) AS prep_avg,
        COALESCE(max(EXTRACT(epoch FROM (finished_at - processing_at))), 0) AS prep_max,

        count(*) FILTER (WHERE paid_at IS NOT NULL AND finished_at IS NOT NULL)::int AS close_count,
        COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(epoch FROM (paid_at - finished_at))), 0) AS close_median,
        COALESCE(percentile_cont(0.9) WITHIN GROUP (ORDER BY EXTRACT(epoch FROM (paid_at - finished_at))), 0) AS close_p90,
        COALESCE(avg(EXTRACT(epoch FROM (paid_at - finished_at))), 0) AS close_avg,
        COALESCE(max(EXTRACT(epoch FROM (paid_at - finished_at))), 0) AS close_max,

        count(*) FILTER (WHERE finished_at IS NOT NULL)::int AS total_prep_count,
        COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(epoch FROM (finished_at - created_at))), 0) AS total_prep_median,
        COALESCE(percentile_cont(0.9) WITHIN GROUP (ORDER BY EXTRACT(epoch FROM (finished_at - created_at))), 0) AS total_prep_p90,
        COALESCE(avg(EXTRACT(epoch FROM (finished_at - created_at))), 0) AS total_prep_avg,
        COALESCE(max(EXTRACT(epoch FROM (finished_at - created_at))), 0) AS total_prep_max,

        count(*) FILTER (WHERE paid_at IS NOT NULL)::int AS full_cycle_count,
        COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(epoch FROM (paid_at - created_at))), 0) AS full_cycle_median,
        COALESCE(percentile_cont(0.9) WITHIN GROUP (ORDER BY EXTRACT(epoch FROM (paid_at - created_at))), 0) AS full_cycle_p90,
        COALESCE(avg(EXTRACT(epoch FROM (paid_at - created_at))), 0) AS full_cycle_avg,
        COALESCE(max(EXTRACT(epoch FROM (paid_at - created_at))), 0) AS full_cycle_max
      FROM orders
      WHERE user_id = ${userId}
        AND status != 'canceled'
        AND created_at >= ${from} AND created_at < ${to}
    `;

    const row = (rows[0] ?? {}) as Record<string, string | number>;

    const stage = (name: string): StageStats => ({
      count: numeric(row[`${name}_count`]),
      avg: numeric(row[`${name}_avg`]),
      median: numeric(row[`${name}_median`]),
      p90: numeric(row[`${name}_p90`]),
      max: numeric(row[`${name}_max`]),
    });

    return {
      wait: stage('wait'),
      prep: stage('prep'),
      close: stage('close'),
      totalPrep: stage('total_prep'),
      fullCycle: stage('full_cycle'),
    };
  }

  /* Platos más lentos de preparar (mínimo 2 pedidos para que sea significativo). */
  async getProductPrepTimes(
    userId: string,
    from: string,
    to: string,
    minOrders = 2,
  ): Promise<ProductPrepRow[]> {
    const sql = getSql();

    const rows = await sql`
      SELECT
        COALESCE(NULLIF(elem->>'menuItemId', ''), lower(btrim(elem->>'name'))) AS product_key,
        max(elem->>'name') AS display_name,
        count(*)::int AS orders,
        COALESCE(avg(EXTRACT(epoch FROM (finished_at - created_at))), 0) AS avg_seconds
      FROM orders, jsonb_array_elements(items) AS elem
      WHERE user_id = ${userId}
        AND status != 'canceled'
        AND created_at >= ${from} AND created_at < ${to}
        AND jsonb_typeof(items) = 'array'
        AND (elem->>'canceled') IS DISTINCT FROM 'true'
        AND finished_at IS NOT NULL
      GROUP BY 1
      HAVING count(*) >= ${minOrders}
      ORDER BY avg_seconds DESC
      LIMIT 10
    `;

    return (rows as {
      product_key: string;
      display_name: string | null;
      orders: string | number;
      avg_seconds: string | number;
    }[]).map((row) => ({
      key: row.product_key,
      name: row.display_name ?? row.product_key,
      orders: numeric(row.orders),
      avgSeconds: numeric(row.avg_seconds),
    }));
  }

  /*
   * Actividad por trabajador. Cada acción se cuenta en el período en que
   * ocurrió: pedidos tomados (created_at), iniciados (processing_at),
   * terminados (finished_at), cobrados (paid_at) y cancelados (canceled_at).
   * Solo se atribuyen acciones que tienen usuario registrado.
   */
  async getWorkerActivity(
    userId: string,
    from: string,
    to: string,
  ): Promise<WorkerActivityRow[]> {
    const sql = getSql();

    const rows = await sql`
      WITH events AS (
        SELECT created_by AS worker_id, created_by_name AS worker_name,
               'created'::text AS kind, total,
               NULL::numeric AS prep_seconds, created_at AS happened_at
        FROM orders
        WHERE user_id = ${userId}
          AND created_by IS NOT NULL
          AND created_at >= ${from} AND created_at < ${to}
        UNION ALL
        SELECT started_by, started_by_name, 'started', total,
               NULL, processing_at
        FROM orders
        WHERE user_id = ${userId}
          AND started_by IS NOT NULL
          AND processing_at >= ${from} AND processing_at < ${to}
        UNION ALL
        SELECT finished_by, finished_by_name, 'finished', total,
               EXTRACT(epoch FROM (finished_at - processing_at)), finished_at
        FROM orders
        WHERE user_id = ${userId}
          AND finished_by IS NOT NULL
          AND finished_at >= ${from} AND finished_at < ${to}
        UNION ALL
        SELECT paid_by, paid_by_name, 'paid', total,
               NULL, paid_at
        FROM orders
        WHERE user_id = ${userId}
          AND paid_by IS NOT NULL
          AND paid_at >= ${from} AND paid_at < ${to}
        UNION ALL
        SELECT canceled_by, canceled_by_name, 'canceled', total,
               NULL, canceled_at
        FROM orders
        WHERE user_id = ${userId}
          AND canceled_by IS NOT NULL
          AND canceled_at >= ${from} AND canceled_at < ${to}
      )
      SELECT
        worker_id,
        max(worker_name) AS worker_name,
        count(*) FILTER (WHERE kind = 'created')::int AS created_orders,
        count(*) FILTER (WHERE kind = 'started')::int AS started_orders,
        count(*) FILTER (WHERE kind = 'finished')::int AS finished_orders,
        count(*) FILTER (WHERE kind = 'paid')::int AS paid_orders,
        count(*) FILTER (WHERE kind = 'canceled')::int AS canceled_orders,
        COALESCE(sum(total) FILTER (WHERE kind = 'paid'), 0) AS collected,
        COALESCE(sum(total) FILTER (WHERE kind = 'canceled'), 0) AS canceled_amount,
        avg(prep_seconds) FILTER (WHERE kind = 'finished') AS avg_prep_seconds,
        max(happened_at) AS last_activity_at
      FROM events
      GROUP BY worker_id
      ORDER BY collected DESC, finished_orders DESC, created_orders DESC
    `;

    return (rows as {
      worker_id: string;
      worker_name: string | null;
      created_orders: string | number;
      started_orders: string | number;
      finished_orders: string | number;
      paid_orders: string | number;
      canceled_orders: string | number;
      collected: string | number;
      canceled_amount: string | number;
      avg_prep_seconds: string | number | null;
      last_activity_at: string | null;
    }[]).map((row) => {
      const paidOrders = numeric(row.paid_orders);
      const collected = numeric(row.collected);
      return {
        id: row.worker_id,
        name: row.worker_name,
        createdOrders: numeric(row.created_orders),
        startedOrders: numeric(row.started_orders),
        finishedOrders: numeric(row.finished_orders),
        paidOrders,
        canceledOrders: numeric(row.canceled_orders),
        collected,
        canceledAmount: numeric(row.canceled_amount),
        averageTicket: paidOrders > 0 ? collected / paidOrders : 0,
        avgPrepSeconds:
          row.avg_prep_seconds === null ? null : numeric(row.avg_prep_seconds),
        lastActivityAt: row.last_activity_at
          ? new Date(row.last_activity_at).toISOString()
          : null,
      };
    });
  }
}

export const statsStore = new StatsStore();
