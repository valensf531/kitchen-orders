import type { MetadataRoute } from 'next';
import { brandingStore } from '@/lib/branding-store';

export const dynamic = 'force-dynamic';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  let branding: Awaited<ReturnType<typeof brandingStore.getInstanceBranding>> = null;
  try {
    branding = await brandingStore.getInstanceBranding();
  } catch {
    /* Sin base accesible: manifest genérico. */
  }
  const name = branding?.name?.trim() || 'Restaurante';
  return {
    name: `${name} · Pedidos`,
    short_name: name.slice(0, 12),
    description: `Pedidos, cocina, salón y caja de ${name}.`,
    start_url: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#fffbf7',
    theme_color: branding?.themePrimary || '#0f766e',
    icons: [
      {
        src: '/api/public/branding/icon',
        sizes: 'any',
        purpose: 'any',
      },
    ],
  };
}
