export interface VendorCreditConfig {
  enabled: boolean;
  name: string;
  url: string;
}

export type VendorCreditPlacement = 'menu' | 'carta';

/* Normaliza lo que viene del env/API. Si no hay configuración, no se muestra. */
export function normalizeVendorCredit(value: unknown): VendorCreditConfig {
  const record =
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    enabled: typeof record.enabled === 'boolean' ? record.enabled : false,
    name:
      typeof record.name === 'string' && record.name.trim()
        ? record.name.trim()
        : 'Lumen',
    url: typeof record.url === 'string' ? record.url.trim() : '',
  };
}

/* Agrega UTMs sin pisar los que ya venga configurados en la landing. */
export function buildVendorHref(
  url: string,
  placement: VendorCreditPlacement,
  referrer?: string,
): string {
  const trimmed = url.trim();
  if (!trimmed) return '';

  const hashIndex = trimmed.indexOf('#');
  const hash = hashIndex >= 0 ? trimmed.slice(hashIndex) : '';
  const withoutHash = hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed;
  const queryIndex = withoutHash.indexOf('?');
  const path = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  const search = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : '';
  const params = new URLSearchParams(search);

  if (!params.has('utm_source')) params.set('utm_source', placement);
  if (!params.has('utm_medium')) params.set('utm_medium', 'footer');
  if (!params.has('utm_campaign')) params.set('utm_campaign', 'vendor_credit');
  if (referrer?.trim() && !params.has('utm_content')) {
    params.set('utm_content', referrer.trim());
  }

  const query = params.toString();
  return `${path}${query ? `?${query}` : ''}${hash}`;
}
