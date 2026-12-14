import { NextRequest, NextResponse } from 'next/server';
import { requireAccess } from '@/lib/access';
import { logError } from '@/lib/log';
import {
  mergeUserPreferences,
  parseUserPreferencesPatch,
} from '@/lib/user-preferences';
import { userPreferencesStore } from '@/lib/user-preferences-store';

/* Preferencias personales del trabajador autenticado. A diferencia de
   /api/users, acá cada rol puede leer y editar sólo lo suyo. */
export async function GET() {
  try {
    const access = await requireAccess();
    if (!access) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const preferences = await userPreferencesStore.get(access.userId);
    return NextResponse.json({ preferences });
  } catch (error) {
    logError('preferences.GET', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const access = await requireAccess();
    if (!access) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const body = await request.json().catch(() => null);
    const parsed = parseUserPreferencesPatch(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const current = await userPreferencesStore.get(access.userId);
    const preferences = await userPreferencesStore.upsert(
      access.userId,
      mergeUserPreferences(current, parsed.patch),
    );
    return NextResponse.json({ preferences });
  } catch (error) {
    logError('preferences.PATCH', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
