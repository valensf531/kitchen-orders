import { NextRequest, NextResponse } from 'next/server';
import { menuStore } from '@/lib/menu-store';
import { requireAdmin } from '@/lib/access';
import { revalidatePublicMenu } from '@/lib/menu-cache';
import { logError } from '@/lib/log';
import { readTrimmedString } from '@/lib/validation';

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
    const name = readTrimmedString(
      (body as Record<string, unknown> | null)?.name,
      { min: 1, max: 100 },
    );
    if (!name) {
      return NextResponse.json(
        { error: 'El nombre de la categoría es obligatorio (máx. 100)' },
        { status: 400 },
      );
    }

    const rawKind = (body as Record<string, unknown>).kind;
    const kind = rawKind === undefined ? undefined : rawKind === 'drink' ? 'drink' : 'food';

    const category = await menuStore.updateCategory(id, userId, name, kind);

    if (!category) {
      return NextResponse.json({ error: 'Category not found' }, { status: 404 });
    }

    revalidatePublicMenu(userId);

    return NextResponse.json({ category });
  } catch (error) {
    logError('menu/categories/[id].PUT', error);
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
    const deleted = await menuStore.deleteCategory(id, userId);
    if (!deleted) {
      return NextResponse.json({ error: 'Category not found' }, { status: 404 });
    }

    revalidatePublicMenu(userId);

    return NextResponse.json({ success: true });
  } catch (error) {
    logError('menu/categories/[id].DELETE', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
