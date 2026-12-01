import { describe, expect, it } from 'vitest';
import { buildVendorHref, normalizeVendorCredit } from '@/lib/vendor-credit';

describe('normalizeVendorCredit', () => {
  it('usa valores seguros por defecto', () => {
    expect(normalizeVendorCredit(null)).toEqual({
      enabled: false,
      name: 'Lumen',
      url: '',
    });
  });

  it('respeta la configuración explícita', () => {
    expect(
      normalizeVendorCredit({
        enabled: true,
        name: 'Lumen',
        url: 'https://lumen.example.com',
      }),
    ).toEqual({
      enabled: true,
      name: 'Lumen',
      url: 'https://lumen.example.com',
    });
  });
});

describe('buildVendorHref', () => {
  it('agrega UTMs de footer', () => {
    const href = buildVendorHref('https://lumen.example.com', 'menu', 'Lo de chiche');
    const url = new URL(href);
    expect(url.searchParams.get('utm_source')).toBe('menu');
    expect(url.searchParams.get('utm_medium')).toBe('footer');
    expect(url.searchParams.get('utm_campaign')).toBe('vendor_credit');
    expect(url.searchParams.get('utm_content')).toBe('Lo de chiche');
  });

  it('conserva UTMs existentes y el hash', () => {
    const href = buildVendorHref(
      'https://lumen.example.com/contacto?utm_source=insta#form',
      'carta',
    );
    expect(href).toContain('utm_source=insta');
    expect(href).toContain('utm_medium=footer');
    expect(href.endsWith('#form')).toBe(true);
  });

  it('devuelve vacío si no hay URL', () => {
    expect(buildVendorHref('', 'menu')).toBe('');
  });
});
