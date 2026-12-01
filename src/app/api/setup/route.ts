import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/access';
import { brandingStore } from '@/lib/branding-store';
import { menuStore } from '@/lib/menu-store';
import { tableStore } from '@/lib/table-store';
import { zoneStore } from '@/lib/zone-store';
import { listStaff } from '@/lib/user-store';
import { logError } from '@/lib/log';

export const dynamic = 'force-dynamic';

/* Estado de la primera configuración. Solo admin. En este modelo hay una
   instancia por restaurante, así que el checklist es por instancia. */
export async function GET() {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [branding, zones, tables, categories, items, staff] = await Promise.all([
      brandingStore.getByUserId(admin.restaurantId).catch(() => null),
      zoneStore.getByUserId(admin.restaurantId).catch(() => []),
      tableStore.getAll(admin.restaurantId).catch(() => []),
      menuStore.getCategories(admin.restaurantId).catch(() => []),
      menuStore.getItems(admin.restaurantId).catch(() => []),
      listStaff(admin.restaurantId).catch(() => []),
    ]);

    const publicBaseUrl = (
      process.env.NEXT_PUBLIC_BASE_URL ||
      process.env.BETTER_AUTH_URL ||
      ''
    ).replace(/\/+$/, '');

    return NextResponse.json({
      branding: {
        name: branding?.name?.trim() ?? '',
        hasLogo: Boolean(branding?.logoUrl),
      },
      zones: zones.map((zone) => ({ slug: zone.slug, name: zone.name })),
      counts: {
        zones: zones.length,
        tables: tables.length,
        categories: categories.length,
        items: items.length,
        availableItems: items.filter((item) => item.available).length,
        staff: staff.length,
      },
      publicBaseUrl,
    });
  } catch (error) {
    logError('setup.GET', error);
    return NextResponse.json(
      { error: 'No se pudo cargar el estado de configuración' },
      { status: 500 },
    );
  }
}
