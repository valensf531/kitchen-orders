import { NextRequest, NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { requireAdmin } from '@/lib/access';
import { statsStore, type ProductSaleRow } from '@/lib/stats-store';
import { menuStore } from '@/lib/menu-store';
import { statsTag } from '@/lib/stats-cache';
import { brandingStore } from '@/lib/branding-store';
import { listRestaurantWorkers } from '@/lib/user-store';
import {
  DEFAULT_CURRENCY_CODE,
  DEFAULT_CURRENCY_SYMBOL,
  DEFAULT_TIMEZONE,
} from '@/lib/locale';
import { logError } from '@/lib/log';

function parseDate(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export interface StatsProduct {
  key: string;
  name: string;
  categoryId: string;
  categoryName: string;
  units: number;
  revenue: number;
}

const EMPTY_WORKER_ACTIVITY = {
  createdOrders: 0,
  startedOrders: 0,
  finishedOrders: 0,
  paidOrders: 0,
  canceledOrders: 0,
  collected: 0,
  canceledAmount: 0,
  averageTicket: 0,
  avgPrepSeconds: null as number | null,
  lastActivityAt: null as string | null,
};

export async function GET(request: NextRequest) {
  try {
    /* Estadísticas solo para admin: ni la UI ni esta API exponen números al personal. */
    const access = await requireAdmin();
    if (!access) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const userId = access.restaurantId;

    const { searchParams } = new URL(request.url);
    const to = parseDate(searchParams.get('to')) ?? new Date();
    const from =
      parseDate(searchParams.get('from')) ??
      new Date(to.getTime() - 30 * 86_400_000);
    if (from.getTime() >= to.getTime()) {
      return NextResponse.json({ error: 'Rango de fechas inválido' }, { status: 400 });
    }

    const fromIso = from.toISOString();
    const toIso = to.toISOString();
    const previousFromIso = new Date(from.getTime() - (to.getTime() - from.getTime())).toISOString();
    const branding = await brandingStore.getByUserId(userId).catch(() => null);
    const timezone = branding?.timezone ?? DEFAULT_TIMEZONE;
    const currencyCode = branding?.currencyCode ?? DEFAULT_CURRENCY_CODE;
    const currencySymbol = branding?.currencySymbol ?? DEFAULT_CURRENCY_SYMBOL;

    const payload = await unstable_cache(
      async () => {
        const [summary, previous, productRows, byDay, byHour, byZone, byChannel, paymentMethods, cancellationReasons, tables, stages, slowest, menuItems, menuCategories, workerActivity, restaurantWorkers] =
          await Promise.all([
            statsStore.getSummary(userId, fromIso, toIso),
            statsStore.getSummary(userId, previousFromIso, fromIso),
            statsStore.getProductSales(userId, fromIso, toIso),
            statsStore.getSalesByDay(userId, fromIso, toIso, timezone),
            statsStore.getSalesByHour(userId, fromIso, toIso, timezone),
            statsStore.getSalesByZone(userId, fromIso, toIso),
            statsStore.getSalesByChannel(userId, fromIso, toIso),
            statsStore.getPaymentMethods(userId, fromIso, toIso),
            statsStore.getCancellationReasons(userId, fromIso, toIso),
            statsStore.getTableStats(userId, fromIso, toIso),
            statsStore.getStageTimings(userId, fromIso, toIso),
            statsStore.getProductPrepTimes(userId, fromIso, toIso),
            menuStore.getItems(userId),
            menuStore.getCategories(userId),
            statsStore.getWorkerActivity(userId, fromIso, toIso),
            listRestaurantWorkers(userId),
          ]);

        /* Mapeo de productos a categorías: por id, con fallback por nombre. */
        const itemById = new Map(menuItems.map((item) => [item.id, item]));
        const itemByName = new Map(
          menuItems.map((item) => [item.name.trim().toLowerCase(), item]),
        );
        const categoryById = new Map(menuCategories.map((category) => [category.id, category.name]));

        const products: StatsProduct[] = productRows.map((row: ProductSaleRow) => {
          const item = itemById.get(row.key) ?? itemByName.get(row.key);
          return {
            key: row.key,
            name: item?.name ?? row.name,
            categoryId: item?.categoryId ?? '',
            categoryName: item ? (categoryById.get(item.categoryId) ?? 'Sin categoría') : 'Fuera de menú',
            units: row.units,
            revenue: row.revenue,
          };
        });

        const categories = menuCategories
          .map((category) => {
            const rows = products.filter((product) => product.categoryId === category.id);
            return {
              id: category.id,
              name: category.name,
              units: rows.reduce((sum, product) => sum + product.units, 0),
              revenue: rows.reduce((sum, product) => sum + product.revenue, 0),
            };
          })
          .sort((a, b) => b.revenue - a.revenue || b.units - a.units);

        /* Platos del menú activo sin ventas en el período. */
        const soldKeys = new Set(products.map((product) => product.key));
        const unsold = menuItems
          .filter((item) => item.available && !soldKeys.has(item.id) && !soldKeys.has(item.name.trim().toLowerCase()))
          .map((item) => ({ id: item.id, name: item.name }));

        /* Perfil por trabajador: personal actual + actividad del período.
           Los usuarios borrados conservan su historial con role 'deleted'. */
        const activityById = new Map(workerActivity.map((row) => [row.id, row]));
        const currentWorkerIds = new Set(restaurantWorkers.map((worker) => worker.id));
        const workers = [
          ...restaurantWorkers.map((worker) => {
            const activity = activityById.get(worker.id);
            return {
              ...EMPTY_WORKER_ACTIVITY,
              ...(activity ?? {}),
              id: worker.id,
              name: worker.name || 'Sin nombre',
              role: worker.role,
            };
          }),
          ...workerActivity
            .filter((row) => !currentWorkerIds.has(row.id))
            .map((row) => ({
              ...EMPTY_WORKER_ACTIVITY,
              ...row,
              name: row.name ?? 'Usuario eliminado',
              role: 'deleted' as const,
            })),
        ].sort(
          (a, b) =>
            b.collected - a.collected ||
            b.finishedOrders - a.finishedOrders ||
            b.createdOrders - a.createdOrders ||
            a.name.localeCompare(b.name),
        );

        return {
          range: { from: fromIso, to: toIso, timezone },
          currencyCode,
          currencySymbol,
          summary,
          previous: {
            orders: previous.orders,
            revenue: previous.revenue,
            collected: previous.collected,
            canceled: previous.canceled,
            averageTicket: previous.averageTicket,
          },
          products,
          categories,
          unsold,
          salesByDay: byDay,
          salesByHour: byHour,
          zones: byZone,
          channels: byChannel,
          paymentMethods,
          cancellations: cancellationReasons,
          tables,
          stages,
          slowestProducts: slowest,
          workers,
        };
      },
      ['stats', userId, fromIso, toIso, timezone, currencySymbol],
      { tags: [statsTag(userId)], revalidate: 60 },
    )();

    return NextResponse.json(payload);
  } catch (error) {
    logError('stats.GET', error);
    return NextResponse.json(
      { error: 'No se pudieron cargar las estadísticas' },
      { status: 500 },
    );
  }
}
