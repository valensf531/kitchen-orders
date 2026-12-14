import { NextResponse } from 'next/server';
import { menuStore } from '@/lib/menu-store';
import { requireAccess } from '@/lib/access';
import { brandingStore } from '@/lib/branding-store';
import { DEFAULT_TIMEZONE } from '@/lib/locale';
import { isWithinSchedule } from '@/lib/menu-schedule';
import { logError } from '@/lib/log';

export async function GET() {
  try {
    const access = await requireAccess();
    if (!access) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = access.restaurantId;

    const [categories, items, tags, branding] = await Promise.all([
      menuStore.getCategories(userId),
      menuStore.getItems(userId),
      menuStore.getTags(userId),
      brandingStore.getByUserId(userId).catch(() => null),
    ]);

    const timezone = branding?.timezone ?? DEFAULT_TIMEZONE;
    const now = new Date();
    const itemsWithAvailability = items.map((item) => {
      const inSchedule = isWithinSchedule(item.schedule, now, timezone);
      const hasStock = item.stock === null || item.stock > 0;
      return {
        ...item,
        orderable: item.available && inSchedule && hasStock,
        unavailableReason: !item.available
          ? 'Pausado'
          : !hasStock
            ? 'Agotado'
            : !inSchedule
              ? 'No disponible ahora'
              : undefined,
      };
    });

    return NextResponse.json({ categories, items: itemsWithAvailability, tags });
  } catch (error) {
    logError('menu.GET', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
