import { NextRequest, NextResponse } from 'next/server';
import { requireAccess } from '@/lib/access';
import { brandingStore } from '@/lib/branding-store';
import { reservationStore, ReservationOverlapError } from '@/lib/reservation-store';
import { tableStore } from '@/lib/table-store';
import {
  MAX_RESERVATION_DAYS,
  isValidDateKey,
  parseReservationInput,
} from '@/lib/reservations';
import { logError } from '@/lib/log';

function daysBetween(from: string, to: string): number {
  const start = Date.UTC(
    Number(from.slice(0, 4)),
    Number(from.slice(5, 7)) - 1,
    Number(from.slice(8, 10)),
  );
  const end = Date.UTC(
    Number(to.slice(0, 4)),
    Number(to.slice(5, 7)) - 1,
    Number(to.slice(8, 10)),
  );
  return Math.round((end - start) / 86_400_000);
}

/* GET /api/reservations?from=YYYY-MM-DD&to=YYYY-MM-DD
   Lista las reservas del rango pedido (la UI pide la grilla del mes). */
export async function GET(request: NextRequest) {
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

    const { searchParams } = new URL(request.url);
    const date = searchParams.get('date');
    const from = searchParams.get('from') ?? date;
    const to = searchParams.get('to') ?? from;

    if (!isValidDateKey(from) || !isValidDateKey(to)) {
      return NextResponse.json(
        { error: 'Indicá un rango de fechas válido (YYYY-MM-DD)' },
        { status: 400 },
      );
    }
    const span = daysBetween(from, to);
    if (span < 0) {
      return NextResponse.json(
        { error: 'La fecha inicial no puede ser posterior a la final' },
        { status: 400 },
      );
    }
    if (span > MAX_RESERVATION_DAYS) {
      return NextResponse.json(
        { error: `El rango no puede superar los ${MAX_RESERVATION_DAYS} días` },
        { status: 400 },
      );
    }

    const reservations = await reservationStore.list(access.restaurantId, from, to);
    return NextResponse.json({ reservations });
  } catch (error) {
    logError('reservations.GET', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/* POST crea una reserva para una mesa concreta y valida solapamientos. */
export async function POST(request: NextRequest) {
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

    const body = await request.json().catch(() => null);
    const parsed = parseReservationInput(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const table = await tableStore.getById(access.restaurantId, parsed.value.tableId);
    if (!table) {
      return NextResponse.json(
        { error: 'La mesa seleccionada no existe' },
        { status: 400 },
      );
    }

    const reservation = await reservationStore.create(
      access.restaurantId,
      parsed.value,
      { number: table.number, zone: table.zone },
      { userId: access.userId, name: access.name },
    );
    return NextResponse.json({ reservation }, { status: 201 });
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
    logError('reservations.POST', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
