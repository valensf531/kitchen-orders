import { NextRequest, NextResponse } from 'next/server';
import { requireAccess } from '@/lib/access';
import { canOperateTables } from '@/lib/permissions';
import { cashSessionStore } from '@/lib/cash-session-store';
import { orderStore } from '@/lib/store';
import { tableStore } from '@/lib/table-store';
import { paymentStore, PaymentError, type PaymentTarget } from '@/lib/payment-store';
import { isPaymentMethod } from '@/lib/payments';
import { freeTableIfEmpty } from '@/lib/order-ops';
import { revalidateStats } from '@/lib/stats-cache';
import { logError } from '@/lib/log';

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

export async function POST(request: NextRequest) {
  try {
    const access = await requireAccess();
    if (!access) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!canOperateTables(access.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Cuerpo inválido' }, { status: 400 });
    }

    const userId = access.restaurantId;
    const targetInput = body.target;
    let target: PaymentTarget;

    if (targetInput?.kind === 'table') {
      const tableId = typeof targetInput.tableId === 'string' ? targetInput.tableId : '';
      if (!tableId) {
        return NextResponse.json({ error: 'Falta la mesa' }, { status: 400 });
      }
      const table = await tableStore.getById(userId, tableId);
      if (!table) {
        return NextResponse.json({ error: 'Mesa no encontrada' }, { status: 404 });
      }
      target = {
        kind: 'table',
        tableId: table.id,
        tableNumber: Number(table.number),
        zone: table.zone ?? null,
      };
    } else if (targetInput?.kind === 'order') {
      const orderId = typeof targetInput.orderId === 'string' ? targetInput.orderId : '';
      if (!orderId) {
        return NextResponse.json({ error: 'Falta el pedido' }, { status: 400 });
      }
      const order = await orderStore.getById(orderId, userId);
      if (!order) {
        return NextResponse.json({ error: 'Pedido no encontrado' }, { status: 404 });
      }
      target = { kind: 'order', orderId: order.id };
    } else {
      return NextResponse.json({ error: 'Cuenta inválida' }, { status: 400 });
    }

    const method = body.paymentMethod;
    if (!isPaymentMethod(method)) {
      return NextResponse.json({ error: 'Medio de pago inválido' }, { status: 400 });
    }

    const discountAmount = roundMoney(Number(body.discountAmount ?? 0));
    const tipAmount = roundMoney(Number(body.tipAmount ?? 0));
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

    const rawItems = body.itemAllocations;
    let itemAllocations:
      | Array<{ orderId: string; itemIndex: number }>
      | undefined;
    if (rawItems !== undefined) {
      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        return NextResponse.json(
          { error: 'Seleccioná al menos un ítem para cobrar.' },
          { status: 400 },
        );
      }
      const cleaned = rawItems.map((entry) => {
        if (
          !entry ||
          typeof entry !== 'object' ||
          typeof entry.orderId !== 'string' ||
          typeof entry.itemIndex !== 'number' ||
          !Number.isInteger(entry.itemIndex) ||
          entry.itemIndex < 0
        ) {
          return null;
        }
        return { orderId: entry.orderId, itemIndex: entry.itemIndex };
      });
      if (cleaned.some((entry) => entry === null)) {
        return NextResponse.json({ error: 'Ítems inválidos' }, { status: 400 });
      }
      itemAllocations = cleaned as Array<{ orderId: string; itemIndex: number }>;
    }

    const grossRaw = body.grossAmount;
    const grossAmount =
      grossRaw === undefined || grossRaw === null ? undefined : Number(grossRaw);
    if (
      grossAmount !== undefined &&
      (!Number.isFinite(grossAmount) || grossAmount < 0)
    ) {
      return NextResponse.json({ error: 'Importe inválido' }, { status: 400 });
    }

    const cashSession = await cashSessionStore.open(userId, {
      id: access.userId,
      name: access.name,
    });

    const result = await paymentStore.createPayment({
      userId,
      target,
      grossAmount,
      itemAllocations,
      discountAmount,
      tipAmount,
      method,
      cashSessionId: cashSession.id,
      paidBy: access.userId,
      paidByName: access.name,
      notes:
        typeof body.notes === 'string' && body.notes.trim()
          ? body.notes.trim().slice(0, 300)
          : undefined,
    });

    if (result.closed) {
      await freeTableIfEmpty(userId, {
        id: result.payment.tableId ?? undefined,
        number: result.payment.tableNumber ?? undefined,
        zone: result.payment.tableZone,
      });
    }

    revalidateStats(userId);

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof PaymentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logError('payments.POST', error);
    return NextResponse.json(
      { error: 'No se pudo registrar el pago' },
      { status: 500 },
    );
  }
}
