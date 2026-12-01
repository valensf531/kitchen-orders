import { NextRequest, NextResponse } from 'next/server';
import { menuStore } from '@/lib/menu-store';
import { requireAccess, requireAdmin } from '@/lib/access';
import { validateItemFields } from '@/lib/menu-validation';
import { revalidatePublicMenu } from '@/lib/menu-cache';
import { deleteStoredImage, resolveMenuImage } from '@/lib/storage';

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();

    const fieldError = validateItemFields(body);
    if (fieldError) {
      return NextResponse.json({ error: fieldError }, { status: 400 });
    }

    /* Solo cambiar disponibilidad (agotado/reponer desde Salón): lo puede
       hacer el vendedor. Cualquier otro cambio es configuración (admin). */
    const keys = Object.keys(body);
    const onlyAvailability =
      keys.length === 1 && keys[0] === 'available' && typeof body.available === 'boolean';

    const access = onlyAvailability ? await requireAccess() : await requireAdmin();
    if (!access) {
      return NextResponse.json({ error: onlyAvailability ? 'Unauthorized' : 'Forbidden' }, { status: onlyAvailability ? 401 : 403 });
    }
    /* Cocina no toca el menú ni siquiera para stock. */
    if (onlyAvailability && access.role === 'kitchen') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const userId = access.restaurantId;

    let nextImageUrl: string | undefined;
    if (body.imageUrl !== undefined) {
      if (body.imageUrl === null || body.imageUrl === '') {
        nextImageUrl = '';
      } else if (typeof body.imageUrl === 'string') {
        try {
          nextImageUrl = await resolveMenuImage(userId, body.imageUrl);
        } catch (error) {
          return NextResponse.json(
            {
              error:
                error instanceof Error
                  ? error.message
                  : 'No se pudo procesar la imagen del producto.',
            },
            { status: 400 },
          );
        }
      } else {
        return NextResponse.json({ error: 'Imagen inválida' }, { status: 400 });
      }
    }

    const previousImage =
      nextImageUrl !== undefined
        ? await menuStore.getItemImage(id, userId)
        : undefined;

    const item = await menuStore.updateItem(id, userId, {
      name: body.name,
      price: body.price,
      categoryId: body.categoryId,
      available: body.available,
      imageUrl: nextImageUrl,
      description: body.description,
      ingredients: body.ingredients,
      tags: body.tags,
      featured: body.featured,
      optionGroups: body.optionGroups,
      stock: body.stock,
      schedule: body.schedule,
    });

    if (!item) {
      return NextResponse.json({ error: 'Item not found' }, { status: 404 });
    }

    if (
      nextImageUrl !== undefined &&
      previousImage &&
      previousImage !== nextImageUrl
    ) {
      await deleteStoredImage(previousImage);
    }

    revalidatePublicMenu(userId);

    return NextResponse.json({ item });
  } catch {
    return NextResponse.json({ error: 'Failed to update item' }, { status: 500 });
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
    const deleted = await menuStore.deleteItem(id, userId);
    if (!deleted) {
      return NextResponse.json({ error: 'Item not found' }, { status: 404 });
    }

    revalidatePublicMenu(userId);

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Failed to delete item' }, { status: 500 });
  }
}
