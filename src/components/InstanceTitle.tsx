'use client';

import { useEffect } from 'react';
import { useInstanceBranding } from '@/hooks/use-instance-branding';

/* Ajusta el título y el color de la barra del navegador con la marca del
   local. El metadata estático queda genérico para no exponer una marca. */
export function InstanceTitle() {
  const branding = useInstanceBranding();

  useEffect(() => {
    if (!branding.name) return;
    document.title = `${branding.name} · Pedidos`;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', branding.themePrimary);
  }, [branding.name, branding.themePrimary]);

  return null;
}
