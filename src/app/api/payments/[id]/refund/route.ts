import { NextRequest, NextResponse } from 'next/server';
import { requireAccess } from '@/lib/access';
import { canOperateTables } from '@/lib/permissions';
import { cashSessionStore } from '@/lib/cash-session-store';
import { paymentStore, PaymentError } from '@/lib/payment-store';
import { revalidateStats } from '@/lib/stats-cache';
import { revalidatePublicMenu } from '@/lib/menu-cache';
import { logError } from '@/lib/log';

/*
 * Anula un cobro completo con motivo y actor. La devolución se imputa a la
 * caja abierta actual; el pago original queda auditado, no se borra.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const access = await requireAccess();
    if (!access) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!canOperateTables(access.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: 'Pago inválido' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    if (!reason) {
      return NextResponse.json(
        { error: 'Indicá el motivo de la devolución.' },
        { status: 400 },
      );
    }

    const cashSession = await cashSessionStore.open(access.restaurantId, {
      id: access.userId,
      name: access.name,
    });

    const result = await paymentStore.refundPayment({
      userId: access.restaurantId,
      paymentId: id,
      reason,
      actor: { id: access.userId, name: access.name },
      cashSessionId: cashSession.id,
    });

    revalidateStats(access.restaurantId);
    revalidatePublicMenu(access.restaurantId);

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof PaymentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logError('payments/[id]/refund.POST', error);
    return NextResponse.json(
      { error: 'No se pudo anular el pago' },
      { status: 500 },
    );
  }
}
