import type { MetadataRoute } from 'next';
import { brandingStore } from '@/lib/branding-store';
import { getInstanceRestaurantId } from '@/lib/instance';

export const dynamic = 'force-dynamic';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  let name = '';
  let themePrimary = '#0f766e';
  try {
    const restaurantId = await getInstanceRestaurantId();
    const branding = restaurantId
      ? await brandingStore.getByUserId(restaurantId)
      : null;
    name = branding?.name?.trim() ?? '';
    themePrimary = branding?.theme.primary ?? '#0f766e';
  } catch {
    /* Sin base accesible: manifest genérico. */
  }
  const displayName = name || 'Restaurante';
  return {
    name: `${displayName} · Pedidos`,
    short_name: displayName.slice(0, 12),
    description: `Pedidos, cocina, salón y caja de ${displayName}.`,
    start_url: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#fffbf7',
    theme_color: themePrimary,
    icons: [
      {
        src: '/api/public/branding/icon?v=2',
        sizes: 'any',
        purpose: 'any',
      },
    ],
  };
}
