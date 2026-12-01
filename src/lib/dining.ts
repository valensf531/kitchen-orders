import type { Order } from '@/types/order';
import type { Table } from '@/types/table';

export interface OpenTableAccount {
  count: number;
  total: number;
  oldestAt: string;
}

type AccountTable = Pick<Table, 'id' | 'number'>;

/*
 * Agrupa los pedidos impagos por mesa para mostrarlos en Salón y en el plano.
 * La mesa se resuelve por table_id estable y, para pedidos viejos, por
 * número + zona. Los cancelados y pagados no forman parte de la cuenta.
 */
export function getOpenTableAccounts(
  orders: Order[],
  tables: AccountTable[],
  zone: string,
): Map<string, OpenTableAccount> {
  const tableById = new Map(tables.map((table) => [table.id, table] as const));
  const tableByNumber = new Map(tables.map((table) => [table.number, table] as const));
  const accounts = new Map<string, OpenTableAccount>();

  for (const order of orders) {
    if (order.status === 'canceled' || order.paidAt) continue;

    let table = order.tableId ? tableById.get(order.tableId) : undefined;
    if (!table && typeof order.tableNumber === 'number') {
      table = tableByNumber.get(order.tableNumber);
      if (table && (order.zone ?? '') !== zone) table = undefined;
    }
    if (!table) continue;

    const current = accounts.get(table.id) ?? {
      count: 0,
      total: 0,
      oldestAt: order.createdAt,
    };
    current.count += 1;
    current.total += Number(order.total) || 0;

    if (
      new Date(order.createdAt).getTime() <
      new Date(current.oldestAt).getTime()
    ) {
      current.oldestAt = order.createdAt;
    }

    accounts.set(table.id, current);
  }

  return accounts;
}
