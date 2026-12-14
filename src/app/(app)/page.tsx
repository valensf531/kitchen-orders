import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { KitchenDisplay } from '@/components/KitchenDisplay';
import { requireAccess } from '@/lib/access';
import { orderStore } from '@/lib/store';
import { zoneStore } from '@/lib/zone-store';

/* Carga inicial en el servidor (RSC): el panel recibe pedidos y zonas ya
   resueltos y el cliente solo mantiene el tiempo real (SSE/polling). */
async function Dashboard() {
  const access = await requireAccess();
  if (!access) redirect('/sign-in');

  const [orders, zones] = await Promise.all([
    orderStore.getAll(access.restaurantId, { activeOnly: true }),
    zoneStore.getByUserId(access.restaurantId),
  ]);

  return <KitchenDisplay initialOrders={orders} initialZones={zones} />;
}

function DashboardSkeleton() {
  return (
    <div className="min-h-screen bg-canvas">
      <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 p-6">
        <div className="h-16 w-16 animate-pulse rounded-2xl bg-line" />
        <div className="h-4 w-32 animate-pulse rounded-full bg-line" />
        <span className="sr-only">Cargando panel</span>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}
