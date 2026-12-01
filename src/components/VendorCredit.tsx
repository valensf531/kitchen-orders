'use client';

import {
  buildVendorHref,
  type VendorCreditConfig,
  type VendorCreditPlacement,
} from '@/lib/vendor-credit';

interface VendorCreditProps {
  config: VendorCreditConfig;
  placement: VendorCreditPlacement;
  referrer?: string;
  className?: string;
}

/* Crédito discreto para captar otros locales. Si no hay URL configurada,
   muestra solo el texto (útil mientras se arma la landing). */
export function VendorCredit({
  config,
  placement,
  referrer,
  className = '',
}: VendorCreditProps) {
  if (!config.enabled || !config.name.trim()) return null;

  const href = buildVendorHref(config.url, placement, referrer);
  const content = (
    <>
      Desarrollado con tecnología de{' '}
      <span className="font-semibold text-[var(--menu-text)]">{config.name}</span>
    </>
  );
  const baseClass =
    'inline-flex items-center justify-center rounded-full px-3 py-1.5 text-[11px] text-[var(--menu-muted)] transition-colors';

  return (
    <div className={`text-center ${className}`}>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={`${baseClass} hover:bg-[var(--menu-primary-soft)] hover:text-[var(--menu-primary)]`}
        >
          {content}
        </a>
      ) : (
        <span className={baseClass}>{content}</span>
      )}
    </div>
  );
}
