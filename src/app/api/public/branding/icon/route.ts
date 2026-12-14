import { NextResponse } from 'next/server';
import { brandingStore } from '@/lib/branding-store';
import { getInstanceRestaurantId } from '@/lib/instance';
import { logError } from '@/lib/log';

export const dynamic = 'force-dynamic';

function safeColor(value: string | null | undefined): string {
  return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#0f766e';
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fallbackIcon(name: string, primary: string): string {
  const initial = (name.trim().charAt(0) || 'R').toUpperCase();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="96" fill="${safeColor(primary)}"/>
  <text x="256" y="272" text-anchor="middle" dominant-baseline="middle"
    font-family="system-ui, -apple-system, sans-serif" font-size="240"
    font-weight="700" fill="#ffffff">${escapeXml(initial)}</text>
</svg>`;
}

/* Sirve el logo del local como icono estable para PWA, favicon y
   notificaciones. Si no hay logo, genera un icono neutro con su inicial. */
export async function GET() {
  try {
    const restaurantId = await getInstanceRestaurantId();
    const branding = restaurantId
      ? await brandingStore.getByUserId(restaurantId)
      : null;
    const logo = branding?.logoUrl ?? '';

    if (logo.startsWith('data:image/')) {
      const base64 = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/.exec(logo);
      if (base64) {
        return new NextResponse(new Uint8Array(Buffer.from(base64[2], 'base64')), {
          headers: {
            'Content-Type': base64[1],
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'public, max-age=0, must-revalidate',
          },
        });
      }
      if (logo.startsWith('data:image/svg+xml,')) {
        const svg = decodeURIComponent(logo.slice('data:image/svg+xml,'.length));
        /* Un SVG abierto directamente puede ejecutar scripts: se sirve con
           CSP vacía para neutralizarlo aunque haya logos viejos. */
        return new NextResponse(svg, {
          headers: {
            'Content-Type': 'image/svg+xml',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
            'Cache-Control': 'public, max-age=0, must-revalidate',
          },
        });
      }
    }

    if (/^https?:\/\//i.test(logo)) {
      return NextResponse.redirect(logo, {
        status: 307,
        headers: { 'Cache-Control': 'public, max-age=300' },
      });
    }

    return new NextResponse(
      fallbackIcon(branding?.name ?? '', branding?.theme.primary ?? '#0f766e'),
      {
        headers: {
          'Content-Type': 'image/svg+xml',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=0, must-revalidate',
        },
      },
    );
  } catch (error) {
    logError('public.branding.icon.GET', error);
    return new NextResponse(fallbackIcon('', '#0f766e'), {
      headers: {
        'Content-Type': 'image/svg+xml',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=0, must-revalidate',
      },
    });
  }
}
