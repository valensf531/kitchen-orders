import { NextRequest, NextResponse } from 'next/server';
import { tableStore } from '@/lib/table-store';
import { orderStore } from '@/lib/store';
import { TableStatus } from '@/types/table';
import { validateManualTableStatusChange } from '@/lib/table-status';
import { canOperateTables } from '@/lib/permissions';
import { requireAccess, requireAdmin } from '@/lib/access';
import { revalidatePublicMenu } from '@/lib/menu-cache';
import { revalidateStats } from '@/lib/stats-cache';
import { cashSessionStore } from '@/lib/cash-session-store';
import { isPaymentMethod } from '@/lib/payments';
import { paymentStore, PaymentError } from '@/lib/payment-store';
import { signTableToken } from '@/lib/table-token';
import { logError } from '@/lib/log';
import { parseTableUpdateInput } from '@/lib/validation';

function isDuplicateTableNumber(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message.includes('Ya existe') ||
      (error as { code?: string }).code === '23505')
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireAccess();
    if (!access) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = access.restaurantId;

    const { id } = await params;
    const table = await tableStore.getById(userId, id);
    
    if (!table) {
      return NextResponse.json(
        { error: 'Table not found' },
        { status: 404 }
      );
    }
    
    return NextResponse.json({
      table: {
        ...table,
        publicToken: signTableToken({
          restaurantId: userId,
          tableId: table.id,
          tableNumber: Number(table.number),
          zone: String(table.zone),
        }),
      },
    });
  } catch (error) {
    logError('tables/[id].GET', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = await requireAccess();
    if (!access) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = access.restaurantId;

    const { id } = await params;
    const raw = await request.json().catch(() => null);
    const parsed = parseTableUpdateInput(raw);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const body = raw as Record<string, unknown>;
    const { number, position, shape, seats } = parsed.value;
    const { status, itemDelivered, closeAccount } = body;

    /* Cambio estructural (número, forma, lugares, posición): solo admin.
       Cambio operativo (estado, cierre de cuenta): vendedor y admin.
       Cocina no toca mesas (ni siquiera operativo). */
    const isStructural =
      number !== undefined || position !== undefined || shape !== undefined || seats !== undefined;
    if (isStructural && !access.isAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (!isStructural && !canOperateTables(access.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (itemDelivered) {
      return NextResponse.json(
        { error: 'itemDelivered is not supported for tables' },
        { status: 400 }
      );
    }
    
    const updateData: { 
      number?: number; 
      status?: TableStatus;
      position?: { x: number; y: number };
      shape?: 'circle' | 'square' | 'rectangle';
      seats?: number;
    } = {};

    const currentTable = await tableStore.getById(userId, id);
    if (!currentTable) {
      return NextResponse.json(
        { error: 'Table not found' },
        { status: 404 }
      );
    }

    if (closeAccount) {
      if (body.paymentMethod !== undefined && !isPaymentMethod(body.paymentMethod)) {
        return NextResponse.json({ error: 'Medio de pago inválido' }, { status: 400 });
      }
      const paymentMethod = isPaymentMethod(body.paymentMethod) ? body.paymentMethod : 'cash';
      const discountAmount = Number(body.discountAmount ?? 0);
      const tipAmount = Number(body.tipAmount ?? 0);
      if (
        !Number.isFinite(discountAmount) ||
        discountAmount < 0 ||
        !Number.isFinite(tipAmount) ||
        tipAmount < 0
      ) {
        return NextResponse.json(
          { error: 'Descuento o propina inválidos' },
          { status: 400 },
        );
      }
      const cashSession = await cashSessionStore.open(userId, {
        id: access.userId,
        name: access.name,
      });
      try {
        const result = await paymentStore.createPayment({
          userId,
          target: {
            kind: 'table',
            tableId: currentTable.id,
            tableNumber: currentTable.number,
            zone: currentTable.zone,
          },
          discountAmount,
          tipAmount,
          method: paymentMethod,
          cashSessionId: cashSession.id,
          paidBy: access.userId,
          paidByName: access.name,
        });
        if (result.closed) updateData.status = 'available';
      } catch (error) {
        if (error instanceof PaymentError) {
          return NextResponse.json({ error: error.message }, { status: error.status });
        }
        throw error;
      }
      revalidateStats(userId);
    }

    /* Cambio manual de estado con cuenta abierta: no se puede liberar ni
       dar por pagada a mano (se cobra en Caja). 422 con mensaje claro. */
    if (status !== undefined && !closeAccount) {
      const validStatuses: TableStatus[] = ['available', 'occupied', 'pending_payment', 'paid'];
      if (!validStatuses.includes(status as TableStatus)) {
        return NextResponse.json({ error: 'Estado inválido' }, { status: 400 });
      }
      const hasOpen = await orderStore.hasOpenOrders(userId, {
        id: currentTable.id,
        number: currentTable.number,
        zone: currentTable.zone,
      });
      const blocked = validateManualTableStatusChange({
        targetStatus: status as TableStatus,
        hasOpenOrders: hasOpen,
        closeAccount: false,
      });
      if (blocked) {
        return NextResponse.json({ error: blocked }, { status: 422 });
      }
    }
    
    if (number !== undefined) updateData.number = number;
    if (status !== undefined) updateData.status = status as TableStatus;
    if (position !== undefined) updateData.position = position;
    if (shape !== undefined) updateData.shape = shape;
    if (seats !== undefined) updateData.seats = seats;
    const table = await tableStore.update(userId, id, updateData);
    
    if (!table) {
      return NextResponse.json(
        { error: 'Table not found' },
        { status: 404 }
      );
    }

    revalidatePublicMenu(userId);

    return NextResponse.json({ table });
  } catch (error) {
    logError('tables/[id].PATCH', error);
    if (isDuplicateTableNumber(error)) {
      return NextResponse.json(
        { error: 'Ya existe una mesa con ese número en el local' },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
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
    const table = await tableStore.getById(userId, id);
    if (!table) {
      return NextResponse.json({ error: 'Table not found' }, { status: 404 });
    }

    const hasOpen = await orderStore.hasOpenOrders(userId, {
      id: table.id,
      number: table.number,
      zone: table.zone,
    });
    if (hasOpen) {
      return NextResponse.json(
        { error: 'La mesa tiene cuentas abiertas. Cobralas o cancelalas antes de eliminarla.' },
        { status: 409 },
      );
    }

    const deleted = await tableStore.delete(userId, id);

    if (!deleted) {
      return NextResponse.json(
        { error: 'Table not found' },
        { status: 404 }
      );
    }

    revalidatePublicMenu(userId);

    return NextResponse.json({ success: true });
  } catch (error) {
    logError('tables/[id].DELETE', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
