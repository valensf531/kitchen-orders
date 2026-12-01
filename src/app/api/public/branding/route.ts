import { NextResponse } from 'next/server';
import { brandingStore } from '@/lib/branding-store';
import { logError } from '@/lib/log';

export const dynamic = 'force-dynamic';

/* Marca que puede leer el login antes de autenticarse. En este modelo hay
   una instancia por restaurante; no expone datos sensibles. */
export async function GET() {
  try {
    const branding = await brandingStore.getInstanceBranding();
    return NextResponse.json(branding ?? { name: '', logoUrl: null, themePrimary: '#0f766e' }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    logError('public.branding.GET', error);
    return NextResponse.json(
      { name: '', logoUrl: null, themePrimary: '#0f766e' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
