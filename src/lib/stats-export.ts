'use client';

/* Exportación a Excel real (XLSX multi-hoja) desde el payload ya cargado.
   Los montos van como número (no texto) para poder sumarlos en Excel. */

import { PAYMENT_METHOD_LABELS } from '@/lib/payments';
import { workerRoleLabel } from '@/lib/stats-format';
import type { PaymentMethod } from '@/types/order';

export interface StatsExportInput {
  range: { from: string; to: string; timezone: string };
  summary: {
    orders: number;
    canceled: number;
    revenue: number;
    collected: number;
    refunds?: number;
    pending: number;
    averageTicket: number;
    discounts: number;
    tips: number;
  };
  products: { name: string; categoryName: string; units: number; revenue: number }[];
  categories: { name: string; units: number; revenue: number }[];
  salesByDay: { day: string; orders: number; revenue: number; collected: number }[];
  salesByHour: { hour: number; orders: number; revenue: number }[];
  zones: { label: string; orders: number; revenue: number }[];
  channels: { label: string; orders: number; revenue: number }[];
  paymentMethods: { method: PaymentMethod; orders: number; total: number }[];
  cancellations: { reason: string; orders: number; amount: number }[];
  tables: { zone: string; table: number; orders: number; revenue: number; avgSeconds: number | null }[];
  workers?: {
    name: string;
    role: string;
    createdOrders: number;
    startedOrders: number;
    finishedOrders: number;
    paidOrders: number;
    canceledOrders: number;
    collected: number;
    canceledAmount: number;
    averageTicket: number;
    avgPrepSeconds: number | null;
  }[];
}

type Sheet = (string | number | null)[][];

function money(value: number): number {
  return Math.round(value * 100) / 100;
}

function sheetFrom(headers: string[], rows: (string | number | null)[][]): Sheet {
  return [headers, ...rows];
}

/* Aplica formato moneda a las columnas indicadas (índices 0-based). */
function applyMoneyFormat(
  XLSX: typeof import('@e965/xlsx'),
  ws: import('@e965/xlsx').WorkSheet,
  moneyCols: number[],
  rowCount: number,
): void {
  const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');
  for (let r = 1; r <= rowCount; r += 1) {
    for (const c of moneyCols) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (cell && typeof cell.v === 'number') cell.z = '#,##0.00';
    }
  }
  ws['!cols'] = range.e.c >= 0 ? Array.from({ length: range.e.c + 1 }, () => ({ wch: 18 })) : [];
}

export async function buildStatsWorkbook(
  input: StatsExportInput,
): Promise<import('@e965/xlsx').WorkBook> {
  const XLSX = await import('@e965/xlsx');
  const wb = XLSX.utils.book_new();

  const add = (name: string, sheet: Sheet, moneyCols: number[]) => {
    const ws = XLSX.utils.aoa_to_sheet(sheet);
    applyMoneyFormat(XLSX, ws, moneyCols, sheet.length - 1);
    XLSX.utils.book_append_sheet(wb, ws, name);
  };

  add(
    'Resumen',
    sheetFrom(
      ['Concepto', 'Valor'],
      [
        ['Período desde', input.range.from.slice(0, 10)],
        ['Período hasta', input.range.to.slice(0, 10)],
        ['Zona horaria', input.range.timezone],
        ['Pedidos', input.summary.orders],
        ['Cancelaciones', input.summary.canceled],
        ['Ventas', money(input.summary.revenue)],
        ['Cobrado', money(input.summary.collected)],
        ['Devoluciones', money(input.summary.refunds ?? 0)],
        ['Descuentos', money(input.summary.discounts)],
        ['Propinas', money(input.summary.tips)],
        ['Pendiente de cobro', money(input.summary.pending)],
        ['Diferencia ventas - cobros', money(input.summary.revenue - input.summary.collected)],
        ['Ticket promedio', money(input.summary.averageTicket)],
      ],
    ),
    [],
  );

  const dayRows = input.salesByDay.map((row) => [
    row.day,
    row.orders,
    money(row.revenue),
    money(row.collected),
    money(row.revenue - row.collected),
  ]);
  add('Por día', sheetFrom(['Día', 'Pedidos', 'Ventas', 'Cobrado', 'A cobrar'], dayRows), [2, 3, 4]);

  add(
    'Por hora',
    sheetFrom(
      ['Hora', 'Pedidos', 'Ventas'],
      input.salesByHour.map((row) => [`${row.hour}:00`, row.orders, money(row.revenue)]),
    ),
    [2],
  );

  add(
    'Productos',
    sheetFrom(
      ['Producto', 'Categoría', 'Unidades', 'Facturación'],
      input.products.map((p) => [p.name, p.categoryName, p.units, money(p.revenue)]),
    ),
    [3],
  );

  add(
    'Categorías',
    sheetFrom(
      ['Categoría', 'Unidades', 'Facturación'],
      input.categories.map((c) => [c.name, c.units, money(c.revenue)]),
    ),
    [2],
  );

  add(
    'Salones',
    sheetFrom(
      ['Salón', 'Pedidos', 'Facturación'],
      input.zones.map((z) => [z.label, z.orders, money(z.revenue)]),
    ),
    [2],
  );

  add(
    'Canales',
    sheetFrom(
      ['Canal', 'Pedidos', 'Facturación'],
      input.channels.map((c) => [c.label, c.orders, money(c.revenue)]),
    ),
    [2],
  );

  add(
    'Medios de pago',
    sheetFrom(
      ['Medio de pago', 'Pedidos', 'Total cobrado'],
      input.paymentMethods.map((method) => [
        PAYMENT_METHOD_LABELS[method.method] ?? 'Otro',
        method.orders,
        money(method.total),
      ]),
    ),
    [2],
  );

  add(
    'Cancelaciones',
    sheetFrom(
      ['Motivo', 'Pedidos', 'Monto cancelado'],
      input.cancellations.map((row) => [row.reason, row.orders, money(row.amount)]),
    ),
    [2],
  );

  if (input.workers && input.workers.length > 0) {
    add(
      'Personal',
      sheetFrom(
        [
          'Trabajador',
          'Rol',
          'Pedidos tomados',
          'Iniciados en cocina',
          'Terminados',
          'Cobros',
          'Cobrado',
          'Ticket promedio',
          'Tiempo prom. cocina (s)',
          'Cancelados',
          'Monto cancelado',
        ],
        input.workers.map((worker) => [
          worker.name,
          workerRoleLabel(worker.role),
          worker.createdOrders,
          worker.startedOrders,
          worker.finishedOrders,
          worker.paidOrders,
          money(worker.collected),
          money(worker.averageTicket),
          worker.avgPrepSeconds == null ? null : Math.round(worker.avgPrepSeconds),
          worker.canceledOrders,
          money(worker.canceledAmount),
        ]),
      ),
      [6, 7, 10],
    );
  }


  add(
    'Mesas',
    sheetFrom(
      ['Salón', 'Mesa', 'Pedidos', 'Facturación', 'Permanencia (s)'],
      input.tables.map((t) => [t.zone, t.table, t.orders, money(t.revenue), t.avgSeconds ?? null]),
    ),
    [3],
  );

  return wb;
}

export async function downloadStatsXlsx(input: StatsExportInput, filename: string): Promise<void> {
  const XLSX = await import('@e965/xlsx');
  const wb = await buildStatsWorkbook(input);
  XLSX.writeFile(wb, filename);
}
