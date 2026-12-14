import { NextRequest, NextResponse } from 'next/server';
import { orderStore } from '@/lib/store';
import { OrderStatus } from '@/types/order';
import { requireAccess } from '@/lib/access';
import { canPerformOrderAction, canSetOrderStatus } from '@/lib/permissions';
import { logError } from '@/lib/log';
import { revalidateStats } from '@/lib/stats-cache';
import { revalidatePublicMenu } from '@/lib/menu-cache';
import { freeTableIfEmpty } from '@/lib/order-ops';
import { cashSessionStore } from '@/lib/cash-session-store';
import { menuStore } from '@/lib/menu-store';
import { isPaymentMethod } from '@/lib/payments';
import { paymentStore, PaymentError } from '@/lib/payment-store';
import { withTransaction } from '@/lib/db';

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
    const order = await orderStore.getById(id, userId);

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    return NextResponse.json({ order });
  } catch (error) {
    logError('orders/[id].GET', error);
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
    const order = await orderStore.getById(id, userId);

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const body = await request.json();

    /* Cobro puntual de un pedido (p. ej. una cuenta huérfana sin mesa). */
    if (body.paid === true) {
      if (!canPerformOrderAction(access.role, 'pay')) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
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
          target: { kind: 'order', orderId: id },
          discountAmount,
          tipAmount,
          method: paymentMethod,
          cashSessionId: cashSession.id,
          paidBy: access.userId,
          paidByName: access.name,
        });
        if (result.closed) {
          await freeTableIfEmpty(userId, {
            id: result.payment.tableId ?? undefined,
            number: result.payment.tableNumber ?? undefined,
            zone: result.payment.tableZone,
          });
        }
      } catch (error) {
        if (error instanceof PaymentError) {
          return NextResponse.json({ error: error.message }, { status: error.status });
        }
        throw error;
      }
      const paidOrder = await orderStore.getById(id, userId);
      if (!paidOrder) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }
      revalidateStats(userId);
      return NextResponse.json({ order: paidOrder });
    }
    
    if (body.itemDelivered !== undefined) {
      if (!canPerformOrderAction(access.role, 'deliver-item')) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      const { index, delivered } = body.itemDelivered;
      
      if (typeof index !== 'number' || typeof delivered !== 'boolean') {
        return NextResponse.json(
          { error: 'Invalid itemDelivered: requires number index and boolean delivered' },
          { status: 400 }
        );
      }
      
      const updatedOrder = await orderStore.updateItemDelivery(id, index, delivered, userId);

      if (!updatedOrder) {
        return NextResponse.json({ error: 'Order or item not found' }, { status: 404 });
      }

      revalidateStats(order.userId);

      return NextResponse.json({ order: updatedOrder });
    }

    if (body.cancelItem !== undefined) {
      if (!canPerformOrderAction(access.role, 'cancel-item')) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      const index = body.cancelItem?.index;
      const reason = body.cancelItem?.reason;
      if (
        typeof index !== 'number' ||
        !Number.isInteger(index) ||
        index < 0 ||
        typeof reason !== 'string' ||
        !reason.trim()
      ) {
        return NextResponse.json(
          { error: 'Indicá el ítem y el motivo de la cancelación' },
          { status: 400 },
        );
      }

      const result = await withTransaction(async (sql) => {
        const canceled = await orderStore.cancelItem(
          id,
          index,
          userId,
          { id: access.userId, name: access.name },
          reason,
          sql,
        );
        if (canceled.ok) {
          await menuStore.restoreStock(userId, [canceled.canceledItem], sql);
        }
        return canceled;
      });

      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }

      if (result.allCanceled) {
        await freeTableIfEmpty(order.userId, {
          id: order.tableId,
          number: order.tableNumber,
          zone: order.zone ?? null,
        });
      }

      revalidateStats(order.userId);
      revalidatePublicMenu(order.userId);

      return NextResponse.json({ order: result.order });
    }

    if (!body.status) {
      return NextResponse.json(
        { error: 'Missing required field: status' },
        { status: 400 }
      );
    }

    const validStatuses: OrderStatus[] = ['received', 'processing', 'finished', 'canceled'];
    if (!validStatuses.includes(body.status)) {
      return NextResponse.json(
        { error: 'Invalid status. Must be one of: ' + validStatuses.join(', ') },
        { status: 400 }
      );
    }

    if (!canSetOrderStatus(access.role, order.status, body.status)) {
      return NextResponse.json(
        {
          error: `No se puede pasar el pedido de "${order.status}" a "${body.status}" con tu rol.`,
        },
        { status: 403 },
      );
    }

    /* Mismo estado: idempotente (doble clic o reintento de red). */
    if (order.status === body.status) {
      return NextResponse.json({ order });
    }

    if (body.status === 'canceled' && (order.paidAt || (order.paidAmount ?? 0) > 0)) {
      return NextResponse.json(
        {
          error: order.paidAt
            ? 'El pedido ya está cobrado. Hace falta una devolución.'
            : 'La cuenta tiene pagos parciales. Completá o anulá el cobro antes de cancelarla.',
        },
        { status: 409 },
      );
    }

    /* Cancelar repone stock: actualización y reposición deben ser atómicas. */
    const updatedOrder =
      body.status === 'canceled'
        ? await withTransaction(async (sql) => {
            const updated = await orderStore.updateStatus(
              id,
              body.status,
              userId,
              { id: access.userId, name: access.name },
              typeof body.reason === 'string' ? body.reason : undefined,
              sql,
            );
            if (updated && order.status !== 'canceled') {
              await menuStore.restoreStock(userId, order.items, sql);
            }
            return updated;
          })
        : await orderStore.updateStatus(
            id,
            body.status,
            userId,
            { id: access.userId, name: access.name },
            typeof body.reason === 'string' ? body.reason : undefined,
          );

    if (!updatedOrder) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    /* Al cancelar, si la mesa queda sin cuenta abierta se libera. */
    if (body.status === 'canceled') {
      revalidatePublicMenu(userId);
      await freeTableIfEmpty(order.userId, {
        id: order.tableId,
        number: order.tableNumber,
        zone: order.zone ?? null,
      });
    }

    revalidateStats(order.userId);

    return NextResponse.json({ order: updatedOrder });
  } catch (error) {
    logError('orders/[id].PATCH', error);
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
    const access = await requireAccess();
    if (!access) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = access.restaurantId;

    const { id } = await params;
    const order = await orderStore.getById(id, userId);

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    /* Borrar pedidos no es acción de cocina (ni tiene UI que lo use). */
    if (!canPerformOrderAction(access.role, 'delete')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (order.paidAt || (order.paidAmount ?? 0) > 0) {
      return NextResponse.json(
        { error: 'El pedido tiene cobros. No se puede eliminar; usá una devolución.' },
        { status: 409 },
      );
    }

    /* Soft-delete: el pedido queda cancelado con actor y motivo (auditoría),
       no se borra físicamente. La cancelación y la reposición de stock son
       atómicas. */
    const body = await request.json().catch(() => ({}));
    const deleted = await withTransaction(async (sql) => {
      const updated = await orderStore.updateStatus(
        id,
        'canceled',
        userId,
        { id: access.userId, name: access.name },
        typeof body.reason === 'string' ? body.reason : 'Eliminado desde el panel',
        sql,
      );
      if (updated && order.status !== 'canceled') {
        await menuStore.restoreStock(userId, order.items, sql);
      }
      return updated;
    });

    if (!deleted) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    /* Si era el último pedido de la mesa, la mesa queda libre. */
    if (order.status !== 'canceled') {
      revalidatePublicMenu(userId);
    }
    await freeTableIfEmpty(order.userId, {
      id: order.tableId,
      number: order.tableNumber,
      zone: order.zone ?? null,
    });

    revalidateStats(order.userId);

    return NextResponse.json({ success: true, order: deleted });
  } catch (error) {
    logError('orders/[id].DELETE', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
