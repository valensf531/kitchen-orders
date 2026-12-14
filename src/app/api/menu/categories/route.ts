import { NextRequest, NextResponse } from 'next/server';
import { menuStore } from '@/lib/menu-store';
import { requireAdmin } from '@/lib/access';
import { revalidatePublicMenu } from '@/lib/menu-cache';
import { logError } from '@/lib/log';
import { readInteger, readTrimmedString } from '@/lib/validation';

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === 'string');
}

export async function PATCH(request: NextRequest) {
  try {
    const admin = await requireAdmin();
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const userId = admin.restaurantId;

    const body = await request.json();
    const order: unknown = body?.order;
    if (!isStringArray(order)) {
      return NextResponse.json({ error: 'Orden de categorías inválido' }, { status: 400 });
    }

    const categories = await menuStore.getCategories(userId);
    const existingIds = new Set(categories.map((category) => category.id));
    const isComplete =
      order.length === categories.length &&
      new Set(order).size === order.length &&
      order.every((id) => existingIds.has(id));
    if (!isComplete) {
      return NextResponse.json({ error: 'Orden de categorías inválido' }, { status: 400 });
    }

    const updated = await menuStore.reorderCategories(userId, order);

    revalidatePublicMenu(userId);

    return NextResponse.json({ categories: updated });
  } catch (error) {
    logError('menu/categories.PATCH', error);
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

    const categories = await menuStore.getCategories(userId);
    const requestedOrder = (body as Record<string, unknown>).order;
    const order =
      requestedOrder === undefined
        ? categories.reduce((max, category) => Math.max(max, category.order), -1) + 1
        : readInteger(requestedOrder, { min: 0, max: 9999 });
    if (order === null) {
      return NextResponse.json({ error: 'El orden de la categoría es inválido' }, { status: 400 });
    }
    const kind = (body as Record<string, unknown>).kind === 'drink' ? 'drink' : 'food';

    const category = await menuStore.createCategory(userId, name, order, kind);

    revalidatePublicMenu(userId);

    return NextResponse.json({ category }, { status: 201 });
  } catch (error) {
    logError('menu/categories.POST', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}