import { NextRequest, NextResponse } from 'next/server';
import { requireAccess } from '@/lib/access';
import { brandingStore } from '@/lib/branding-store';
import { reservationStore, ReservationOverlapError } from '@/lib/reservation-store';
import { tableStore } from '@/lib/table-store';
import {
  mergeReservationInput,
  parseReservationUpdate,
} from '@/lib/reservations';
import { logError } from '@/lib/log';
import type { ReservationInput } from '@/types/reservation';

/* PATCH /api/reservations/[id]
   Permite editar cualquier campo, incluido el estado (llegada, no-show,
   cancelación). Si cambia la mesa, se actualiza la foto número/zona. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const access = await requireAccess();
    if (!access) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (access.role === 'kitchen') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (!(await brandingStore.isReservationsEnabled(access.restaurantId))) {
      return NextResponse.json(
        { error: 'El módulo de reservas está desactivado.' },
        { status: 403 },
      );
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: 'Id inválido' }, { status: 400 });
    }

    const existing = await reservationStore.getById(access.restaurantId, id);
    if (!existing) {
      return NextResponse.json({ error: 'Reserva no encontrada' }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const parsed = parseReservationUpdate(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const base: ReservationInput = {
      customerName: existing.customerName,
      customerPhone: existing.customerPhone,
      partySize: existing.partySize,
      date: existing.date,
      time: existing.time,
      durationMinutes: existing.durationMinutes,
      tableId: existing.tableId,
      notes: existing.notes,
      status: existing.status,
    };
    const merged = mergeReservationInput(base, parsed.value);

    let table = { number: existing.tableNumber, zone: existing.zone };
    if (parsed.value.tableId !== undefined && parsed.value.tableId !== existing.tableId) {
      const nextTable = await tableStore.getById(access.restaurantId, merged.tableId);
      if (!nextTable) {
        return NextResponse.json(
          { error: 'La mesa seleccionada no existe' },
          { status: 400 },
        );
      }
      table = { number: nextTable.number, zone: nextTable.zone };
    }

    const reservation = await reservationStore.update(
      access.restaurantId,
      id,
      merged,
      table,
      { userId: access.userId, name: access.name },
    );
    if (!reservation) {
      return NextResponse.json({ error: 'Reserva no encontrada' }, { status: 404 });
    }
    return NextResponse.json({ reservation });
  } catch (error) {
    if (error instanceof ReservationOverlapError) {
      return NextResponse.json(
        {
          error: `La mesa ${error.conflict.tableNumber} ya tiene una reserva a las ${error.conflict.time}.`,
          conflict: error.conflict,
        },
        { status: 409 },
      );
    }
    logError('reservations/[id].PATCH', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/* DELETE borra la reserva (correcciones del personal). */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const access = await requireAccess();
    if (!access) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (access.role === 'kitchen') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (!(await brandingStore.isReservationsEnabled(access.restaurantId))) {
      return NextResponse.json(
        { error: 'El módulo de reservas está desactivado.' },
        { status: 403 },
      );
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: 'Id inválido' }, { status: 400 });
    }

    const removed = await reservationStore.remove(access.restaurantId, id);
    if (!removed) {
      return NextResponse.json({ error: 'Reserva no encontrada' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    logError('reservations/[id].DELETE', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
