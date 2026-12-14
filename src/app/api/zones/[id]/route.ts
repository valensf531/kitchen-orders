import { NextRequest, NextResponse } from 'next/server';
import { zoneStore, toZoneSlug } from '@/lib/zone-store';
import { tableStore } from '@/lib/table-store';
import { orderStore } from '@/lib/store';
import { requireAdmin } from '@/lib/access';
import { revalidatePublicMenu } from '@/lib/menu-cache';
import { logError } from '@/lib/log';
import { parseZoneName } from '@/lib/validation';

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const userId = admin.restaurantId;

    const { id } = await params;
    const body = await request.json().catch(() => null);
    const parsed = parseZoneName(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const slug = toZoneSlug(parsed.value);
    if (!slug) {
      return NextResponse.json(
        { error: 'El nombre de la zona no genera un identificador válido' },
        { status: 400 },
      );
    }

    const zone = await zoneStore.update(id, userId, {
      name: parsed.value,
      slug,
    });

    if (!zone) {
      return NextResponse.json({ error: 'Zone not found' }, { status: 404 });
    }

    revalidatePublicMenu(userId);

    return NextResponse.json({ zone });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Ya existe') ||
        (error as { code?: string }).code === '23505')
    ) {
      return NextResponse.json(
        { error: 'Ya existe una zona con ese nombre' },
        { status: 409 },
      );
    }
    logError('zones/[id].PUT', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const userId = admin.restaurantId;

    const { id } = await params;
    const zone = await zoneStore.getById(id, userId);
    if (!zone) {
      return NextResponse.json({ error: 'Zone not found' }, { status: 404 });
    }

    const tables = await tableStore.getByZone(userId, zone.slug);
    for (const table of tables) {
      const hasOpen = await orderStore.hasOpenOrders(userId, {
        id: table.id,
        number: table.number,
        zone: table.zone,
      });
      if (hasOpen) {
        return NextResponse.json(
          {
            error: `La zona tiene cuentas abiertas (mesa ${table.number}). Cobralas o cancelalas antes de eliminarla.`,
          },
          { status: 409 },
        );
      }
    }

    const result = await zoneStore.delete(id, userId);

    if (!result.deleted) {
      return NextResponse.json({ error: 'Zone not found' }, { status: 404 });
    }

    revalidatePublicMenu(userId);

    return NextResponse.json({ success: true, tablesDeleted: result.tablesDeleted });
  } catch (error) {
    logError('zones/[id].DELETE', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
