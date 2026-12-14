import { NextRequest, NextResponse } from 'next/server';
import { zoneStore, toZoneSlug } from '@/lib/zone-store';
import { requireAccess, requireAdmin } from '@/lib/access';
import { revalidatePublicMenu } from '@/lib/menu-cache';
import { logError } from '@/lib/log';
import { parseZoneName } from '@/lib/validation';

export async function GET() {
  try {
    const access = await requireAccess();
    if (!access) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = access.restaurantId;
    const zones = await zoneStore.getByUserId(userId);
    return NextResponse.json({ zones });
  } catch (error) {
    logError('zones.GET', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const userId = admin.restaurantId;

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

    const zone = await zoneStore.create(userId, {
      name: parsed.value,
      slug,
    });

    revalidatePublicMenu(userId);

    return NextResponse.json({ zone }, { status: 201 });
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
    logError('zones.POST', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
