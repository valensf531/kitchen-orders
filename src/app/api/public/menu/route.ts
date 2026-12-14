import { NextRequest, NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { menuStore, InsufficientStockError } from '@/lib/menu-store';
import { brandingStore } from '@/lib/branding-store';
import { DEFAULT_MENU_THEME } from '@/lib/menu-theme';
import { normalizeMenuStyle } from '@/lib/menu-style';
import { tableStore } from '@/lib/table-store';
import { zoneStore } from '@/lib/zone-store';
import { resolvePublicTable } from '@/lib/public-table';
import { withTransaction } from '@/lib/db';
import { orderStore } from '@/lib/store';
import { resolveOrderItems } from '@/lib/pricing';
import { checkRateLimitDb } from '@/lib/rate-limit';
import { publicMenuTag, revalidatePublicMenu } from '@/lib/menu-cache';
import { revalidateStats } from '@/lib/stats-cache';
import { verifyTableToken } from '@/lib/table-token';
import { logError } from '@/lib/log';
import { DEFAULT_TIMEZONE } from '@/lib/locale';
import { isWithinSchedule } from '@/lib/menu-schedule';
import { normalizeVendorCredit } from '@/lib/vendor-credit';
import { resolvePublicRestaurantId } from '@/lib/instance';

/* Armado del payload del menú público con caché y tag de invalidación. */
const loadPublicMenu = (userId: string) =>
  unstable_cache(
    async () => {
      const [categories, items, tables, tags, itemCounts, branding, zones] = await Promise.all([
        menuStore.getCategories(userId),
        menuStore.getItems(userId),
        tableStore.getAll(userId),
        menuStore.getTags(userId),
        orderStore.getItemCounts(userId),
        brandingStore.getByUserId(userId).catch(() => null),
        zoneStore.getByUserId(userId).catch(() => []),
      ]);

      const timezone = branding?.timezone ?? DEFAULT_TIMEZONE;
      const now = new Date();
      const availableItems = items
        .filter((item) => item.available)
        .map((item) => {
          const inSchedule = isWithinSchedule(item.schedule, now, timezone);
          const hasStock = item.stock === null || item.stock > 0;
          return {
            ...item,
            price: Number(item.price) || 0,
            /* Las fotos en S3/R2 van directo a la CDN; las data URLs viejas
               siguen pasando por la ruta pública con cache inmutable. */
            imageUrl: item.imageUrl
              ? /^https?:\/\//i.test(item.imageUrl)
                ? item.imageUrl
                : `/api/public/menu/image/${item.id}?v=${encodeURIComponent(item.updatedAt)}&restaurant=${encodeURIComponent(userId)}`
              : undefined,
            orderable: inSchedule && hasStock,
            unavailableReason: !hasStock
              ? 'Agotado'
              : !inSchedule
                ? 'No disponible ahora'
                : undefined,
          };
        });

      /* Los más pedidos: prioriza órdenes nuevas (por id), con fallback por nombre. */
      const popularItems = availableItems
        .filter((item) => item.orderable)
        .map((item) => ({
          id: item.id,
          count:
            itemCounts.byMenuItemId.get(item.id) ??
            itemCounts.byName.get(item.name.trim().toLowerCase()) ??
            0,
        }))
        .filter((entry) => entry.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, 6);

      return {
        restaurantId: userId,
        menuStyle: normalizeMenuStyle(branding?.menuStyle),
        theme: branding?.theme ?? DEFAULT_MENU_THEME,
        currencySymbol: branding?.currencySymbol ?? '$',
        currencyCode: branding?.currencyCode ?? 'ARS',
        branding: branding
          ? { name: branding.name, logoUrl: branding.logoUrl }
          : { name: '', logoUrl: null },
        categories,
        items: availableItems,
        tags,
        popularItems,
        vendorCredit: normalizeVendorCredit({
          enabled: (process.env.SHOW_VENDOR_CREDIT ?? 'true').toLowerCase() !== 'false',
          name: process.env.VENDOR_NAME || 'Lumen',
          url: process.env.VENDOR_URL || '',
        }),
        tables: tables.map((table) => ({
          id: table.id,
          number: Number(table.number),
          zone: String(table.zone),
        })),
        zones: zones.map((zone) => ({ slug: zone.slug, name: zone.name })),
      };
    },
    ['public-menu', userId],
    { tags: [publicMenuTag(userId)], revalidate: 60 },
  )();

export async function GET(request: NextRequest) {
  const resolved = await resolvePublicRestaurantId(
    new URL(request.url).searchParams.get('restaurant'),
  );
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }
  try {
    return NextResponse.json(await loadPublicMenu(resolved.restaurantId));
  } catch (error) {
    logError('public-menu.GET', error);
    return NextResponse.json({ error: 'No se pudo cargar el menú' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 });
    }
    const resolvedRestaurant = await resolvePublicRestaurantId(
      typeof body.restaurantId === 'string' ? body.restaurantId : null,
    );
    if (!resolvedRestaurant.ok) {
      return NextResponse.json(
        { error: resolvedRestaurant.error },
        { status: resolvedRestaurant.status },
      );
    }
    const userId = resolvedRestaurant.restaurantId;
    const tableNumber = Number(body.tableNumber);
    if (
      !Number.isInteger(tableNumber) ||
      tableNumber <= 0 ||
      !Array.isArray(body.items) ||
      body.items.length === 0
    ) {
      return NextResponse.json({ error: 'Mesa e items son obligatorios' }, { status: 400 });
    }

    /* Límite por IP + mesa para frenar spam de pedidos. */
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
    const limit = await checkRateLimitDb(
      `public-order:${ip}:${userId}:${tableNumber}`,
      10,
      60_000,
    );
    if (!limit.allowed) {
      return NextResponse.json(
        { error: 'Demasiados pedidos seguidos. Esperá un momento e intentá de nuevo.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(Math.max(1, Math.ceil(limit.resetAfterMs / 1000))),
            'X-RateLimit-Remaining': '0',
          },
        },
      );
    }

    const tables = await tableStore.getAll(userId);
    const requestedZone = typeof body.zone === 'string' ? body.zone.trim() : '';
    /* La mesa debe existir y el id coincidir con el número (nada de ids
       viejos con otro número): si no, 400/409 con mensaje claro. */
    const resolvedTable = resolvePublicTable(tables, {
      tableId: body.tableId,
      tableNumber,
      zone: requestedZone,
    });
    if (!resolvedTable.ok) {
      return NextResponse.json({ error: resolvedTable.error }, { status: resolvedTable.status });
    }
    const table = tables.find((t) => t.id === resolvedTable.table.id);
    if (!table) {
      return NextResponse.json({ error: 'La mesa no existe' }, { status: 400 });
    }

    /* El QR de la mesa incluye un token firmado: sin él no se puede pedir. */
    if (
      !verifyTableToken(body.tableToken, {
        restaurantId: userId,
        tableId: table.id,
        tableNumber: Number(table.number),
        zone: String(table.zone),
      })
    ) {
      return NextResponse.json(
        { error: 'QR inválido. Escaneá el QR de tu mesa para hacer el pedido.' },
        { status: 403 },
      );
    }

    const rawIdempotencyKey =
      typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
    const clientOrderId = rawIdempotencyKey ? rawIdempotencyKey.slice(0, 100) : undefined;
    if (clientOrderId) {
      const existing = await orderStore.getByClientOrderId(userId, clientOrderId);
      if (existing) {
        return NextResponse.json({ order: existing, duplicate: true }, { status: 200 });
      }
    }

    /* Precios y total SIEMPRE desde la base: se ignora lo que manda el cliente. */
    const menuItems = await menuStore.getItems(userId);
    const categories = await menuStore.getCategories(userId);
    const branding = await brandingStore.getByUserId(userId).catch(() => null);
    const timezone = branding?.timezone ?? DEFAULT_TIMEZONE;
    const categoryKinds = new Map(categories.map((c) => [c.id, c.kind] as const));
    const resolved = resolveOrderItems(menuItems, body.items, {
      strict: true,
      categoryKinds,
      timezone,
    });
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.error }, { status: 400 });
    }

    if (table.status === 'available' || table.status === 'paid') {
      /* Mesa liberada pero con cuentas impagas: no las pisamos ni las damos
         por cobradas en silencio. Pedimos intervención del personal. */
      const hasOpen = await orderStore.hasOpenOrders(userId, {
        id: table.id,
        number: table.number,
        zone: table.zone,
      });
      if (hasOpen) {
        return NextResponse.json(
          { error: 'La mesa tiene una cuenta abierta. Llamá al personal.' },
          { status: 409 },
        );
      }
    }

    let order;
    try {
      order = await withTransaction(async (sql) => {
        await menuStore.reserveStock(userId, resolved.items, sql);
        return orderStore.create(
          {
            userId,
            customerName:
              typeof body.customerName === 'string' && body.customerName.trim()
                ? body.customerName.trim().slice(0, 100)
                : `Cliente mesa ${tableNumber}`,
            tableNumber,
            tableId: table.id,
            clientOrderId,
            zone: table.zone,
            source: 'qr-menu',
            notes:
              typeof body.notes === 'string' && body.notes.trim()
                ? body.notes.trim().slice(0, 300)
                : undefined,
            items: resolved.items,
            total: resolved.total,
          },
          sql,
        );
      });
    } catch (error) {
      if (error instanceof InsufficientStockError) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
      /* Otra pestaña/retry ganó la carrera: devolvemos el pedido existente. */
      if (clientOrderId && (error as { code?: string })?.code === '23505') {
        const existing = await orderStore.getByClientOrderId(userId, clientOrderId);
        if (existing) {
          return NextResponse.json({ order: existing, duplicate: true }, { status: 200 });
        }
      }
      throw error;
    }
    await tableStore.updateStatus(userId, table.id, 'occupied');
    revalidatePublicMenu(userId);
    revalidateStats(userId);
    return NextResponse.json({ order }, { status: 201 });
  } catch (error) {
    logError('public-menu.POST', error);
    return NextResponse.json({ error: 'No se pudo enviar el pedido' }, { status: 500 });
  }
}
