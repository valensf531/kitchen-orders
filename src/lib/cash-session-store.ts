import { getSql } from '@/lib/db';

export type CashSessionStatus = 'open' | 'closed';

export interface CashSession {
  id: string;
  userId: string;
  status: CashSessionStatus;
  openedBy: string | null;
  openedByName: string | null;
  openedAt: string;
  openingAmount: number;
  closedBy: string | null;
  closedByName: string | null;
  closedAt: string | null;
  closingAmount: number | null;
  expectedAmount: number | null;
  difference: number | null;
  notes: string | null;
}

export interface CashSessionSummary {
  orders: number;
  total: number;
  refundTotal: number;
  netTotal: number;
  cashTotal: number;
  refundCashTotal: number;
  cardTotal: number;
  transferTotal: number;
  otherTotal: number;
  discountTotal: number;
  tipTotal: number;
}

type CashSessionRow = {
  id: string;
  user_id: string;
  status: string;
  opened_by: string | null;
  opened_by_name: string | null;
  opened_at: string;
  opening_amount: string | number;
  closed_by: string | null;
  closed_by_name: string | null;
  closed_at: string | null;
  closing_amount: string | number | null;
  expected_amount: string | number | null;
  difference: string | number | null;
  notes: string | null;
};

const amount = (value: string | number | null): number =>
  value === null ? 0 : Number.parseFloat(String(value)) || 0;

function mapRow(row: CashSessionRow): CashSession {
  return {
    id: row.id,
    userId: row.user_id,
    status: row.status === 'closed' ? 'closed' : 'open',
    openedBy: row.opened_by,
    openedByName: row.opened_by_name,
    openedAt: row.opened_at,
    openingAmount: amount(row.opening_amount),
    closedBy: row.closed_by,
    closedByName: row.closed_by_name,
    closedAt: row.closed_at,
    closingAmount: row.closing_amount === null ? null : amount(row.closing_amount),
    expectedAmount: row.expected_amount === null ? null : amount(row.expected_amount),
    difference: row.difference === null ? null : amount(row.difference),
    notes: row.notes,
  };
}

class CashSessionStore {
  async getOpen(userId: string): Promise<CashSession | null> {
    const sql = getSql();
    const rows = await sql`
      SELECT * FROM cash_sessions
      WHERE user_id = ${userId} AND status = 'open'
      LIMIT 1
    `;
    return rows.length > 0 ? mapRow(rows[0] as CashSessionRow) : null;
  }

  async open(
    userId: string,
    actor: { id: string; name: string | null },
    openingAmount = 0,
  ): Promise<CashSession> {
    const existing = await this.getOpen(userId);
    if (existing) return existing;

    const sql = getSql();
    const id = `CASH-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const now = new Date().toISOString();
    try {
      const rows = await sql`
        INSERT INTO cash_sessions (
          id, user_id, status, opened_by, opened_by_name, opened_at, opening_amount
        ) VALUES (
          ${id}, ${userId}, 'open', ${actor.id}, ${actor.name}, ${now},
          ${Math.round(openingAmount * 100) / 100}
        )
        RETURNING *
      `;
      return mapRow(rows[0] as CashSessionRow);
    } catch (error) {
      // Otra pestaña abrió la caja al mismo tiempo: devolvemos la existente.
      if ((error as { code?: string })?.code === '23505') {
        const current = await this.getOpen(userId);
        if (current) return current;
      }
      throw error;
    }
  }

  async getSummary(userId: string, sessionId: string): Promise<CashSessionSummary> {
    const sql = getSql();
    const rows = await sql`
      WITH payments AS (
        SELECT * FROM order_payments
        WHERE user_id = ${userId}
          AND cash_session_id = ${sessionId}
      ),
      refunds AS (
        SELECT * FROM order_payments
        WHERE user_id = ${userId} AND refund_session_id = ${sessionId}
      )
      SELECT
        (SELECT count(*)::int FROM payments) AS orders,
        (SELECT COALESCE(sum(total_charged), 0) FROM payments) AS total,
        (SELECT COALESCE(sum(total_charged), 0) FROM refunds) AS refund_total,
        (SELECT COALESCE(sum(total_charged) FILTER (WHERE method = 'cash'), 0) FROM payments) AS cash_total,
        (SELECT COALESCE(sum(total_charged) FILTER (WHERE method = 'cash'), 0) FROM refunds) AS refund_cash_total,
        (SELECT COALESCE(sum(total_charged) FILTER (WHERE method = 'card'), 0) FROM payments) AS card_total,
        (SELECT COALESCE(sum(total_charged) FILTER (WHERE method = 'transfer'), 0) FROM payments) AS transfer_total,
        (SELECT COALESCE(sum(total_charged) FILTER (WHERE method = 'other'), 0) FROM payments) AS other_total,
        (SELECT COALESCE(sum(discount_amount), 0) FROM payments) AS discount_total,
        (SELECT COALESCE(sum(tip_amount), 0) FROM payments) AS tip_total
    `;
    const row = (rows[0] ?? {}) as Record<string, string | number>;
    const total = amount(row.total as string | number);
    const refundTotal = amount(row.refund_total as string | number);
    return {
      orders: Number(row.orders) || 0,
      total,
      refundTotal,
      netTotal: Math.round((total - refundTotal) * 100) / 100,
      cashTotal: amount(row.cash_total as string | number),
      refundCashTotal: amount(row.refund_cash_total as string | number),
      cardTotal: amount(row.card_total as string | number),
      transferTotal: amount(row.transfer_total as string | number),
      otherTotal: amount(row.other_total as string | number),
      discountTotal: amount(row.discount_total as string | number),
      tipTotal: amount(row.tip_total as string | number),
    };
  }

  async close(
    userId: string,
    actor: { id: string; name: string | null },
    closingAmount: number,
    notes?: string,
  ): Promise<{ session: CashSession; summary: CashSessionSummary } | null> {
    const current = await this.getOpen(userId);
    if (!current) return null;

    const sql = getSql();
    const summary = await this.getSummary(userId, current.id);
    const expected = Math.round(
      (current.openingAmount + summary.cashTotal - summary.refundCashTotal) * 100,
    ) / 100;
    const closing = Math.round(closingAmount * 100) / 100;
    const difference = Math.round((closing - expected) * 100) / 100;
    const now = new Date().toISOString();
    const rows = await sql`
      UPDATE cash_sessions
      SET status = 'closed',
          closed_by = ${actor.id},
          closed_by_name = ${actor.name},
          closed_at = ${now},
          closing_amount = ${closing},
          expected_amount = ${expected},
          difference = ${difference},
          notes = ${notes ?? null}
      WHERE id = ${current.id} AND user_id = ${userId} AND status = 'open'
      RETURNING *
    `;
    if (rows.length === 0) return null;
    return { session: mapRow(rows[0] as CashSessionRow), summary };
  }
}

export const cashSessionStore = new CashSessionStore();
